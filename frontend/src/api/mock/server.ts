import { getDeviceId } from '../../lib/device';
import { ApiError, type Api } from '../api';
import type {
  ClothesTips,
  Load,
  LoadProfile,
  MachineDetail,
  MachineSummary,
  Pick,
  RecentReport,
  RoomDetail,
  RoomSummary,
  Setting,
  SettingStat,
} from '../types';
import { DB_VERSION, seed, seedPastLoads, type DB, type LoadRow, type MachineRow } from './seed';

// An in-browser stand-in for the backend. It follows the status rules in the
// handoff doc closely enough to click through every flow, and keeps its state
// in localStorage so a refresh doesn't lose your timer.

const KEY = 'bl-mock-db';
const MIN = 60_000;
const RESEED_AFTER = 6 * 60 * MIN;

let db: DB | null = null;

function load(): DB {
  if (db) return db;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DB;
      if (parsed.version === DB_VERSION && Date.now() - parsed.seededAt < RESEED_AFTER) db = parsed;
    }
  } catch {
    /* fall through to a fresh seed */
  }
  if (!db) {
    db = seed();
    db.loads.push(...seedPastLoads(getDeviceId()));
    save();
  }
  return db;
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    /* ignore */
  }
}

const wait = (ms = 140) => new Promise((r) => setTimeout(r, ms));
const iso = (t: number) => new Date(t).toISOString();

function machineRow(id: string): MachineRow {
  const m = load().machines[id];
  if (!m) throw new ApiError(404, `No machine ${id}`);
  return m;
}

function openReports(machineId: string) {
  return load().reports.filter((r) => r.machineId === machineId && r.kind === 'problem' && r.open);
}

const reportCount = (machineId: string) => openReports(machineId).reduce((n, r) => n + 1 + r.sameCount, 0);
const confidence = (n: number): 1 | 2 | 3 => (n >= 10 ? 3 : n >= 3 ? 2 : 1);

function summary(m: MachineRow, now: number): MachineSummary {
  return {
    id: m.id,
    number: m.number,
    type: m.type,
    status: m.status,
    inUseUntil: m.inUseUntil && m.inUseUntil > now ? iso(m.inUseUntil) : null,
    topReason: m.status === 'working' ? null : m.topReason,
    openReports: reportCount(m.id),
    map: m.map,
  };
}

function roomSummary(roomId: string, name: string, now: number): RoomSummary {
  const ms = Object.values(load().machines).filter((m) => m.roomId === roomId);
  const count = (type: 'washer' | 'dryer') => {
    const all = ms.filter((m) => m.type === type);
    const working = all.filter((m) => m.status === 'working');
    return {
      total: all.length,
      working: working.length,
      free: working.filter((m) => !(m.inUseUntil && m.inUseUntil > now)).length,
    };
  };
  return { id: roomId, name, washers: count('washer'), dryers: count('dryer') };
}

function bestSetting(settings: SettingStat[]): SettingStat | null {
  const enough = settings.filter((s) => s.loads >= 3);
  const pool = enough.length ? enough : settings.filter((s) => s.loads > 0);
  if (!pool.length) return null;
  return [...pool].sort((a, b) => b.worked / b.loads - a.worked / a.loads || b.loads - a.loads)[0];
}

function locationOf(m: MachineRow): { location: string; stackLabel: string } {
  if (!m.map) return { location: 'Laundry room', stackLabel: m.type === 'dryer' ? 'Top of its stack' : 'Bottom of its stack' };
  const side = { left: 'left side', right: 'right side', wall: 'right wall', block: 'end block' }[m.map.side];
  return { location: `Aisle ${m.map.aisle} · ${side}`, stackLabel: `Stack ${m.map.stack} · ${m.map.pos}` };
}

function loadDto(l: LoadRow, now: number): Load {
  const m = machineRow(l.machineId);
  const room = load().rooms.find((r) => r.id === m.roomId)!;
  return {
    id: l.id,
    machineId: l.machineId,
    machineNumber: m.number,
    machineType: m.type,
    roomName: room.name,
    setting: l.setting,
    extraMin: l.extraMin,
    startedAt: iso(l.startedAt),
    endsAt: iso(l.endsAt),
    state: l.cancelled ? 'cancelled' : l.endsAt > now ? 'running' : 'done',
    rated: l.rated,
  };
}

export function settingPrefs(type: 'washer' | 'dryer', load: LoadProfile): Setting[] {
  if (type === 'dryer') {
    if (load.avoidShrink || load.fabric === 'delicate') return ['low', 'medium'];
    if (load.thickness === 'thick') return ['high', 'medium'];
    return ['medium', 'high', 'low'];
  }
  if (load.fabric === 'delicate') return ['delicate', 'cold'];
  if (load.colors === 'darks' || load.avoidShrink) return ['cold', 'warm'];
  if (load.colors === 'lights' && load.thickness === 'thick') return ['hot', 'warm'];
  return ['warm', 'cold'];
}

function pickFor(m: MachineRow, load: LoadProfile, now: number): Pick & { score: number } {
  const prefs = settingPrefs(m.type, load);
  const candidates = m.settings.filter((s) => prefs.includes(s.setting) && s.loads > 0);
  const stat =
    [...candidates].sort((a, b) => b.worked / b.loads - a.worked / a.loads || prefs.indexOf(a.setting) - prefs.indexOf(b.setting))[0] ??
    bestSetting(m.settings) ??
    m.settings[0];
  const share = stat.loads ? stat.worked / stat.loads : 0;
  const free = !(m.inUseUntil && m.inUseUntil > now);
  return {
    machineId: m.id,
    number: m.number,
    type: m.type,
    setting: stat.setting,
    extraMin: stat.extraMin,
    worked: stat.worked,
    loads: stat.loads,
    confidence: confidence(stat.loads),
    free,
    score: share * Math.min(stat.loads, 10) / 10 + (free ? 0.3 : 0),
  };
}

export const TIP_RULES: { match: RegExp; tip?: string; hang?: string }[] = [
  { match: /jean|denim/i, tip: 'Turn jeans inside out so they fade less.' },
  { match: /hoodie|sweatshirt/i, tip: 'Zip the hoodies and empty the pockets.' },
  { match: /gym|athletic|workout|legging|sports bra/i, tip: 'Skip dryer sheets with gym clothes. They trap smell.', hang: 'Leggings and sports bras. Heat wears out the stretch.' },
  { match: /towel/i, tip: 'Dry towels apart from clothes with zippers so they don’t snag.' },
  { match: /sheet|bedding/i, tip: 'Shake sheets out first so they don’t ball up and stay damp.' },
  { match: /sweater|wool|knit/i, hang: 'Wool sweaters. Lay them flat to dry so they keep their shape.' },
  { match: /delicate|silk|lace/i, tip: 'Put delicates in a mesh bag.', hang: 'Silk and lace.' },
  { match: /new.*(black|dark)|(black|dark).*new/i, tip: 'Wash new dark clothes alone the first time. The dye can bleed.' },
  { match: /dark/i, tip: 'Wash darks cold and inside out.' },
];

export function createMockApi(): Api {
  return {
    async rooms() {
      await wait();
      const now = Date.now();
      return load().rooms.map((r) => roomSummary(r.id, r.name, now));
    },

    async room(roomId): Promise<RoomDetail> {
      await wait();
      const now = Date.now();
      const room = load().rooms.find((r) => r.id === roomId);
      if (!room) throw new ApiError(404, `No room ${roomId}`);
      const machines = Object.values(load().machines)
        .filter((m) => m.roomId === roomId)
        .sort((a, b) => a.number - b.number)
        .map((m) => summary(m, now));
      return { ...roomSummary(room.id, room.name, now), hasMap: room.hasMap, machines };
    },

    async machine(id): Promise<MachineDetail> {
      await wait();
      const now = Date.now();
      const m = machineRow(id);
      const room = load().rooms.find((r) => r.id === m.roomId)!;
      const open = openReports(id).sort((a, b) => b.at - a.at);
      const best = bestSetting(m.settings);
      const recent: RecentReport[] = load()
        .reports.filter((r) => r.machineId === id)
        .sort((a, b) => b.at - a.at)
        .slice(0, 4)
        .map((r) => ({ id: r.id, kind: r.kind, reason: r.reason, setting: r.setting, extraMin: r.extraMin, at: iso(r.at), sameCount: r.sameCount }));
      const count = reportCount(id);
      return {
        ...summary(m, now),
        roomId: room.id,
        roomName: room.name,
        ...locationOf(m),
        washId: m.washId,
        statusUpdatedAt: iso(m.statusUpdatedAt),
        lastReportAt: open[0] ? iso(open[0].at) : null,
        confidence: confidence(count),
        staffNote: m.staffNote,
        openReportId: open[0]?.id ?? null,
        cycleMinutes: m.cycleMinutes,
        best: best?.setting ?? null,
        samples: m.settings.reduce((n, s) => n + s.loads, 0),
        settings: m.settings,
        history: m.history,
        recentReports: recent,
      };
    },

    async report(id, body) {
      await wait(300);
      const m = machineRow(id);
      const r = { id: `r-${Date.now()}`, machineId: id, kind: 'problem' as const, reason: body.reason, setting: body.setting, extraMin: body.extraMin, at: Date.now(), sameCount: 0, open: true, deviceId: getDeviceId() };
      load().reports.push(r);
      if (m.status === 'working' || m.status === 'unconfirmed') {
        m.status = 'caution';
        m.statusUpdatedAt = Date.now();
      }
      if (m.status === 'caution') m.topReason = body.reason;
      m.clearVotes = 0;
      const stat = m.settings.find((s) => s.setting === body.setting);
      if (stat) stat.loads += 1;
      save();
      return { reportId: r.id };
    },

    async confirm(id, body) {
      await wait(250);
      const m = machineRow(id);
      const open = openReports(id).sort((a, b) => b.at - a.at);
      const target = (body.reportId && open.find((r) => r.id === body.reportId)) || open[0];
      if (body.kind === 'same_here' || body.kind === 'still_broken') {
        if (target) target.sameCount += 1;
        if (m.status === 'unconfirmed') m.status = 'caution';
        m.statusUpdatedAt = Date.now();
        m.clearVotes = 0;
      } else {
        m.clearVotes += 1;
        if (m.clearVotes >= 2 && (m.status === 'caution' || m.status === 'unconfirmed')) {
          m.status = 'working';
          m.topReason = null;
          m.statusUpdatedAt = Date.now();
          open.forEach((r) => (r.open = false));
        }
      }
      save();
      return { status: m.status };
    },

    async outcome(id, body) {
      await wait(250);
      const m = machineRow(id);
      const worked = body.result === 'dry' || body.result === 'clean';
      const stat = m.settings.find((s) => s.setting === body.setting);
      if (stat) {
        stat.loads += 1;
        if (worked) stat.worked += 1;
      }
      const reason = body.result === 'too_hot' ? 'too_hot' : body.result === 'soaking' || body.result === 'damp' ? 'still_wet' : worked ? null : 'something_else';
      load().reports.push({ id: `r-${Date.now()}`, machineId: id, kind: worked ? 'worked' : 'problem', reason, setting: body.setting, extraMin: body.extraMin, at: Date.now(), sameCount: 0, open: false, deviceId: getDeviceId() });
      if (worked) {
        m.clearVotes += 1;
        if (m.clearVotes >= 2 && (m.status === 'caution' || m.status === 'unconfirmed')) {
          m.status = 'working';
          m.topReason = null;
          openReports(id).forEach((r) => (r.open = false));
        }
      }
      const l = body.loadId ? load().loads.find((x) => x.id === body.loadId) : undefined;
      if (l) {
        l.rated = true;
        l.firstTry = worked;
      }
      save();
      return { ok: true };
    },

    async recommendations({ roomId, load: profile }) {
      await wait(350);
      const now = Date.now();
      const ms = Object.values(load().machines).filter((m) => m.roomId === roomId);
      const good = ms.filter((m) => m.status === 'working');
      const rank = (type: 'washer' | 'dryer') =>
        good
          .filter((m) => m.type === type)
          .map((m) => pickFor(m, profile, now))
          .sort((a, b) => b.score - a.score)
          .map(({ score: _score, ...p }) => p);
      const needWash = profile.need !== 'dry';
      const needDry = profile.need !== 'wash';
      return {
        washers: needWash ? rank('washer').slice(0, 2) : [],
        dryers: needDry ? rank('dryer').slice(0, 3) : [],
        problems: ms
          .filter((m) => m.status !== 'working' && ((m.type === 'washer' && needWash) || (m.type === 'dryer' && needDry)))
          .map((m) => ({ machineId: m.id, number: m.number, type: m.type, status: m.status })),
      };
    },

    async clothesTips({ machineId, text, chips, avoidShrinking }): Promise<ClothesTips> {
      await wait(700);
      const m = machineRow(machineId);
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
      const pick = pickFor(m, profile, Date.now());
      const best = bestSetting(m.settings);
      const fasterStat = m.type === 'dryer' && pick.setting !== 'high' ? m.settings.find((s) => s.setting === 'high') : undefined;
      const name = `${m.type === 'dryer' ? 'Dryer' : 'Washer'} ${m.number}`;
      const shrinkable = /hoodie|sweat|cotton|jean/i.test(all);
      return {
        setting: pick.setting,
        extraMin: pick.extraMin,
        worked: pick.worked,
        loads: pick.loads,
        why:
          m.type === 'dryer'
            ? avoidShrinking
              ? `${pick.setting === 'low' ? 'Low' : 'Medium'} heat is gentler on cotton${pick.extraMin ? `, and the extra ${pick.extraMin} min still gets it dry on ${name}` : ''}.`
              : `This is what dried most loads on ${name}.`
            : `This is what worked for most loads like yours on ${name}.`,
        faster:
          fasterStat && fasterStat.loads > 0
            ? { setting: 'high', extraMin: fasterStat.extraMin, worked: fasterStat.worked, loads: fasterStat.loads, note: avoidShrinking && shrinkable ? 'may shrink cotton' : 'shorter, hotter' }
            : best && best.setting !== pick.setting
              ? { setting: best.setting, extraMin: best.extraMin, worked: best.worked, loads: best.loads, note: 'most loads on this machine' }
              : null,
        beforeYouStart: tips.slice(0, 3),
        hangToDry: hang[0] ?? null,
      };
    },

    async startLoad({ machineId, setting, extraMin }) {
      await wait(250);
      const m = machineRow(machineId);
      if (m.status === 'out_of_order') throw new ApiError(409, `${m.type === 'dryer' ? 'Dryer' : 'Washer'} ${m.number} is out of order`);
      const now = Date.now();
      const deviceId = getDeviceId();
      // One running load per machine per device.
      load().loads.filter((l) => l.deviceId === deviceId && l.machineId === machineId && !l.cancelled && l.endsAt > now).forEach((l) => (l.cancelled = true));
      const row: LoadRow = {
        id: `l-${now}`,
        deviceId,
        machineId,
        setting,
        extraMin,
        startedAt: now,
        endsAt: now + (m.cycleMinutes + extraMin) * MIN,
        cancelled: false,
        rated: false,
        firstTry: null,
      };
      load().loads.push(row);
      m.inUseUntil = row.endsAt;
      save();
      return loadDto(row, now);
    },

    async updateLoad(loadId, body) {
      await wait(150);
      const l = load().loads.find((x) => x.id === loadId);
      if (!l) throw new ApiError(404, 'No such load');
      const m = machineRow(l.machineId);
      if ('cancel' in body) {
        l.cancelled = true;
        m.inUseUntil = null;
      } else {
        l.endsAt += body.addMin * MIN;
        l.extraMin += body.addMin;
        m.inUseUntil = l.endsAt;
      }
      save();
      return loadDto(l, Date.now());
    },

    async loads() {
      await wait(120);
      const now = Date.now();
      const mine = load().loads.filter((l) => l.deviceId === getDeviceId() && !l.cancelled);
      const week = mine.filter((l) => l.endsAt <= now && now - l.startedAt < 7 * 24 * 60 * MIN);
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
      await wait(80);
      return { ok: true };
    },
  };
}

/** Demo helpers for the fake data only. */
export const mockControls = {
  reset() {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
    db = null;
  },
  /** Make a running load finish in a few seconds, to try the "done" flow. */
  finishSoon(loadId: string) {
    const l = load().loads.find((x) => x.id === loadId);
    if (!l) return;
    l.endsAt = Date.now() + 3000;
    machineRow(l.machineId).inUseUntil = l.endsAt;
    save();
  },
};
