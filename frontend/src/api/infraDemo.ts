import { settingsFor } from '../lib/labels';
import { ApiError, type Api } from './api';
import { createCaller } from './http';
import { TIP_RULES, settingPrefs } from './mock/server';
import type {
  HistoryDay,
  Load,
  LoadProfile,
  MachineDetail,
  MachineStatus,
  MachineSummary,
  MachineType,
  Pick,
  ReportReason,
  RoomSummary,
  SettingStat,
} from './types';

// Talks to Member C's deployed integration demo (infra/demo/backend on the
// `Vicky` branch) and turns its v1-style answers into the v2 shapes the
// screens use. Turn it on with VITE_API_CONTRACT=infra-demo.
//
// What that server has: GET /rooms, GET /rooms/{roomId}/machines,
// GET + POST /machines/{machineId}/reports (body: { issueType }).
// Everything else is filled in here:
//   - status comes from report times (v2's 48h rule, then a fade, see below)
//   - timers, ratings and device settings stay on this device
//   - picks and clothes tips use the same rules as the fake data, with no stats
// Delete this file once the v2 backend is deployed.

interface CRoom {
  roomId: string;
  name: string;
}
interface CMachine {
  roomId: string;
  machineId: string; // "demo-room:D01"
  code: string; // "demod01": used as the v2 machine id, like "hs-33"
  type: MachineType;
  label?: string;
}
interface CReport {
  reportId: string;
  machineId: string;
  createdAt: string;
  issueType: string;
}
type Items<T> = { items: T[] };

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** v2: a report in the last 48h means Caution; older and unconfirmed means Unconfirmed. */
const CAUTION_FOR = 48 * HOUR;
/** This server can't record "Works now", so reports stop counting after this. */
const FADE_AFTER = 14 * DAY;
const HISTORY_DAYS = 30;
const CYCLE_MIN: Record<MachineType, number> = { dryer: 45, washer: 32 };

const ISSUE_FOR: Record<ReportReason, string> = {
  still_wet: 'NOT_DRYING',
  too_hot: 'OTHER',
  wont_start: 'WONT_START',
  took_payment: 'WONT_START',
  leaking_or_smells: 'LEAKING',
  something_else: 'OTHER',
};
const REASON_FOR: Record<string, ReportReason> = {
  NOT_DRYING: 'still_wet',
  WONT_START: 'wont_start',
  LEAKING: 'leaking_or_smells',
  OTHER: 'something_else',
};
const reasonOf = (r: CReport): ReportReason => REASON_FOR[r.issueType] ?? 'something_else';

const iso = (t: number) => new Date(t).toISOString();
const time = (r: CReport) => new Date(r.createdAt).getTime();
const confidence = (n: number): 1 | 2 | 3 => (n >= 10 ? 3 : n >= 3 ? 2 : 1);
const enc = encodeURIComponent;

function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "demo-room:D01" → 1. Falls back to the label, then to 1. */
function numberOf(m: CMachine): number {
  const digits = (m.machineId.split(':').pop() ?? '').match(/\d+/) ?? (m.label ?? '').match(/\d+/);
  return digits ? Number(digits[0]) : 1;
}

/** Small promise cache so a room screen doesn't hit the API's 5 req/s throttle. */
function cache<T>(ttlMs: number) {
  const entries = new Map<string, { at: number; value: Promise<T> }>();
  return {
    get(key: string, load: () => Promise<T>): Promise<T> {
      const hit = entries.get(key);
      if (hit && Date.now() - hit.at < ttlMs) return hit.value;
      const value = load();
      entries.set(key, { at: Date.now(), value });
      value.catch(() => entries.delete(key));
      return value;
    },
    clear: () => entries.clear(),
  };
}

// ---- Loads (timers) and ratings: kept on this device ----------------------

const LOADS_KEY = 'bl-infra-demo-loads';

interface LocalLoad extends Omit<Load, 'startedAt' | 'endsAt' | 'state'> {
  startedAt: number;
  endsAt: number;
  cancelled: boolean;
  firstTry: boolean | null;
}

function readLoads(): LocalLoad[] {
  try {
    return JSON.parse(localStorage.getItem(LOADS_KEY) ?? '[]') as LocalLoad[];
  } catch {
    return [];
  }
}
function writeLoads(loads: LocalLoad[]) {
  try {
    localStorage.setItem(LOADS_KEY, JSON.stringify(loads));
  } catch {
    /* private mode: timers last for this visit only */
  }
}
function loadDto(l: LocalLoad, now: number): Load {
  const { cancelled, firstTry: _firstTry, ...rest } = l;
  return {
    ...rest,
    startedAt: iso(l.startedAt),
    endsAt: iso(l.endsAt),
    state: cancelled ? 'cancelled' : l.endsAt > now ? 'running' : 'done',
  };
}
/** "In use" comes from timers. This server has none, so only this device's timers show. */
function inUseUntil(machineId: string, now: number): number | null {
  const ends = readLoads()
    .filter((l) => l.machineId === machineId && !l.cancelled && l.endsAt > now)
    .map((l) => l.endsAt);
  return ends.length ? Math.max(...ends) : null;
}

// ---- The adapter -----------------------------------------------------------

export function createInfraDemoApi(baseUrl: string): Api {
  const call = createCaller(baseUrl);
  const roomsCache = cache<CRoom[]>(60_000);
  const machinesCache = cache<CMachine[]>(30_000);
  const reportsCache = cache<CReport[]>(10_000);

  const listRooms = () => roomsCache.get('all', async () => (await call<Items<CRoom>>('GET', '/rooms')).items);
  const listMachines = (roomId: string) =>
    machinesCache.get(roomId, async () => (await call<Items<CMachine>>('GET', `/rooms/${enc(roomId)}/machines`)).items);
  const listReports = (machineId: string) =>
    reportsCache.get(machineId, async () => {
      const { items } = await call<Items<CReport>>('GET', `/machines/${enc(machineId)}/reports?limit=100`);
      return [...items].sort((a, b) => time(b) - time(a));
    });

  async function findRoom(roomId: string): Promise<CRoom> {
    const room = (await listRooms()).find((r) => r.roomId === roomId);
    if (!room) throw new ApiError(404, `No room ${roomId}`);
    return room;
  }

  /** v2 machine ids are the short code; the old "room:label" id works too. */
  async function findMachine(id: string): Promise<{ m: CMachine; room: CRoom }> {
    for (const room of await listRooms()) {
      const m = (await listMachines(room.roomId)).find((x) => x.code === id || x.machineId === id);
      if (m) return { m, room };
    }
    throw new ApiError(404, `No machine ${id}`);
  }

  function statusOf(reports: CReport[], now: number): { status: MachineStatus; open: CReport[] } {
    const open = reports.filter((r) => now - time(r) < FADE_AFTER);
    if (!open.length) return { status: 'working', open };
    return { status: now - time(open[0]) < CAUTION_FOR ? 'caution' : 'unconfirmed', open };
  }

  function summary(m: CMachine, reports: CReport[], now: number): MachineSummary {
    const { status, open } = statusOf(reports, now);
    const until = inUseUntil(m.code, now);
    return {
      id: m.code,
      number: numberOf(m),
      type: m.type,
      status,
      inUseUntil: until ? iso(until) : null,
      topReason: open[0] ? reasonOf(open[0]) : null,
      openReports: open.length,
      map: null,
    };
  }

  async function roomMachines(roomId: string, now: number): Promise<MachineSummary[]> {
    const machines = await listMachines(roomId);
    const reports = await Promise.all(machines.map((m) => listReports(m.machineId)));
    return machines.map((m, i) => summary(m, reports[i], now)).sort((a, b) => a.number - b.number);
  }

  function roomSummary(room: CRoom, machines: MachineSummary[], now: number): RoomSummary {
    const count = (type: MachineType) => {
      const all = machines.filter((m) => m.type === type);
      const working = all.filter((m) => m.status === 'working');
      return {
        total: all.length,
        working: working.length,
        free: working.filter((m) => !(m.inUseUntil && new Date(m.inUseUntil).getTime() > now)).length,
      };
    };
    return { id: room.roomId, name: room.name, washers: count('washer'), dryers: count('dryer') };
  }

  async function postReport(m: CMachine, issueType: string): Promise<string> {
    // The server takes only { issueType }: setting, extra time and details are dropped.
    const res = await call<CReport>('POST', `/machines/${enc(m.machineId)}/reports`, { issueType });
    reportsCache.clear();
    return res.reportId;
  }

  const noStats = (type: MachineType): SettingStat[] =>
    settingsFor(type).map((setting) => ({ setting, worked: 0, loads: 0, extraMin: null, ...(type === 'washer' ? { extraRinse: 0 } : {}) }));

  return {
    async rooms() {
      const now = Date.now();
      const rooms = await listRooms();
      return Promise.all(rooms.map(async (r) => roomSummary(r, await roomMachines(r.roomId, now), now)));
    },

    async room(roomId) {
      const now = Date.now();
      const room = await findRoom(roomId);
      const machines = await roomMachines(roomId, now);
      return { ...roomSummary(room, machines, now), hasMap: false, machines };
    },

    async machine(id): Promise<MachineDetail> {
      const now = Date.now();
      const { m, room } = await findMachine(id);
      const reports = await listReports(m.machineId);
      const { open } = statusOf(reports, now);
      const history: HistoryDay[] = [];
      for (let i = HISTORY_DAYS - 1; i >= 0; i--) {
        const date = dayKey(now - i * DAY);
        history.push({ date, worked: 0, problem: reports.filter((r) => dayKey(time(r)) === date).length, bySetting: {} });
      }
      return {
        ...summary(m, reports, now),
        roomId: room.roomId,
        roomName: room.name,
        location: room.name,
        stackLabel: '',
        washId: 'not in the demo data',
        statusUpdatedAt: open[0]?.createdAt ?? iso(now),
        lastReportAt: open[0]?.createdAt ?? null,
        confidence: confidence(open.length),
        staffNote: null,
        openReportId: open[0]?.reportId ?? null,
        cycleMinutes: CYCLE_MIN[m.type],
        best: null,
        samples: 0,
        settings: noStats(m.type),
        history,
        recentReports: reports.slice(0, 4).map((r) => ({
          id: r.reportId,
          kind: 'problem',
          reason: reasonOf(r),
          setting: null,
          extraMin: null,
          at: r.createdAt,
          sameCount: 0,
        })),
      };
    },

    async report(id, body) {
      const { m } = await findMachine(id);
      return { reportId: await postReport(m, ISSUE_FOR[body.reason]) };
    },

    async confirm(id, body) {
      if (body.kind === 'works_now') throw new ApiError(501, 'the demo server can’t record “Works now” yet');
      // "Same here" and "Still broken" become one more report of the same kind.
      const { m } = await findMachine(id);
      const reports = await listReports(m.machineId);
      const target = reports.find((r) => r.reportId === body.reportId) ?? reports[0];
      await postReport(m, target?.issueType ?? 'OTHER');
      return { status: 'caution' };
    },

    async outcome(_id, body) {
      // No ratings on this server: just mark this device's load as rated.
      const loads = readLoads();
      const l = body.loadId ? loads.find((x) => x.id === body.loadId) : undefined;
      if (l) {
        l.rated = true;
        l.firstTry = body.result === 'dry' || body.result === 'clean';
        writeLoads(loads);
      }
      return { ok: true };
    },

    async recommendations({ roomId, load }) {
      const now = Date.now();
      const machines = await roomMachines(roomId, now);
      const needWash = load.need !== 'dry';
      const needDry = load.need !== 'wash';
      const picks = (type: MachineType): Pick[] =>
        machines
          .filter((m) => m.type === type && m.status === 'working')
          .map((m) => ({
            machineId: m.id,
            number: m.number,
            type,
            setting: settingPrefs(type, load)[0],
            extraMin: null,
            worked: 0,
            loads: 0,
            confidence: 1 as const,
            free: !(m.inUseUntil && new Date(m.inUseUntil).getTime() > now),
          }))
          .sort((a, b) => Number(b.free) - Number(a.free));
      return {
        washers: needWash ? picks('washer').slice(0, 2) : [],
        dryers: needDry ? picks('dryer').slice(0, 3) : [],
        problems: machines
          .filter((m) => m.status !== 'working' && ((m.type === 'washer' && needWash) || (m.type === 'dryer' && needDry)))
          .map((m) => ({ machineId: m.id, number: m.number, type: m.type, status: m.status })),
      };
    },

    async clothesTips({ machineId, text, chips, avoidShrinking }) {
      const { m } = await findMachine(machineId);
      const all = `${text} ${chips.join(' ')}`;
      const tips: string[] = [];
      const hang: string[] = [];
      for (const rule of TIP_RULES) {
        if (!rule.match.test(all)) continue;
        if (rule.tip && !tips.includes(rule.tip)) tips.push(rule.tip);
        if (rule.hang && !hang.includes(rule.hang)) hang.push(rule.hang);
      }
      if (!tips.length) tips.push('Empty pockets and close zippers before you start.');
      const profile: LoadProfile = {
        need: m.type === 'dryer' ? 'dry' : 'wash',
        thickness: /jean|towel|hoodie|sweat/i.test(all) ? 'thick' : 'mixed',
        fabric: /delicate|silk|lace|wool/i.test(all) ? 'delicate' : 'cotton',
        size: 'full',
        colors: /dark|black/i.test(all) ? 'darks' : 'mixed',
        avoidShrink: avoidShrinking,
      };
      return {
        setting: settingPrefs(m.type, profile)[0],
        extraMin: null,
        worked: 0,
        loads: 0,
        why: 'Nobody has rated loads on this machine yet, so this is the usual pick for clothes like yours.',
        faster: null,
        beforeYouStart: tips.slice(0, 3),
        hangToDry: hang[0] ?? null,
      };
    },

    async startLoad({ machineId, setting, extraMin }) {
      const { m, room } = await findMachine(machineId);
      const now = Date.now();
      const loads = readLoads();
      // One running load per machine on this device.
      loads.filter((l) => l.machineId === m.code && !l.cancelled && l.endsAt > now).forEach((l) => (l.cancelled = true));
      const row: LocalLoad = {
        id: `l-${now}`,
        machineId: m.code,
        machineNumber: numberOf(m),
        machineType: m.type,
        roomName: room.name,
        setting,
        extraMin,
        startedAt: now,
        endsAt: now + (CYCLE_MIN[m.type] + extraMin) * MIN,
        cancelled: false,
        rated: false,
        firstTry: null,
      };
      writeLoads([...loads, row]);
      return loadDto(row, now);
    },

    async updateLoad(loadId, body) {
      const loads = readLoads();
      const l = loads.find((x) => x.id === loadId);
      if (!l) throw new ApiError(404, 'No such load');
      if ('cancel' in body) l.cancelled = true;
      else {
        l.endsAt += body.addMin * MIN;
        l.extraMin += body.addMin;
      }
      writeLoads(loads);
      return loadDto(l, Date.now());
    },

    async loads() {
      const now = Date.now();
      const mine = readLoads().filter((l) => !l.cancelled);
      const week = mine.filter((l) => l.endsAt <= now && now - l.startedAt < 7 * DAY);
      const rated = week.filter((l) => l.rated);
      return {
        running: mine.filter((l) => l.endsAt > now).sort((a, b) => a.endsAt - b.endsAt).map((l) => loadDto(l, now)),
        done: mine.filter((l) => l.endsAt <= now).sort((a, b) => b.endsAt - a.endsAt).slice(0, 10).map((l) => loadDto(l, now)),
        week: {
          loads: week.length,
          firstTry: rated.filter((l) => l.firstTry).length,
          firstTryOf: rated.length,
          avgCycleMin: week.length ? Math.round(week.reduce((n, l) => n + (l.endsAt - l.startedAt), 0) / week.length / MIN) : 0,
        },
      };
    },

    async saveDevice() {
      // No device endpoint on this server; settings are already saved on the device.
      return { ok: true };
    },
  };
}

/** Demo helpers, like the fake data's: they only touch this device's timers. */
export const infraDemoControls = {
  reset() {
    try {
      localStorage.removeItem(LOADS_KEY);
    } catch {
      /* ignore */
    }
  },
  finishSoon(loadId: string) {
    const loads = readLoads();
    const l = loads.find((x) => x.id === loadId);
    if (!l) return;
    l.endsAt = Date.now() + 3000;
    writeLoads(loads);
  },
};
