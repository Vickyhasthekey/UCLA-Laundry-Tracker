import type { Api } from './api';
import { createCaller } from './http';
import { createMockApi, mockControls } from './mock/server';
import type { MachineDetail, MachineStatus, MachineSummary, RecentReport, ReportReason, RoomDetail } from './types';

// Demo mode (VITE_API_CONTRACT=infra-demo): the fake data, so every screen
// looks exactly as designed (all rooms, the Hedrick map, setting stats,
// history, timers), with two Hedrick machines wired to Member C's deployed
// demo API (infra/demo on the `Vicky` branch):
//   - their status and problem reports come from that server
//   - new reports, "Same here" and "Still broken" on them are sent there
//   - "Works now" and How dry? ratings are counted on this device, because
//     that server can't store them
// Everything else is the fake data. Delete this file once v2 is deployed.

/** Hardcoded for now: machine in the fake data → machine on the demo API. */
const LINKS: Record<string, string> = {
  'hs-33': 'demo-room:D01', // Hedrick Dryer 33
  'hs-28': 'demo-room:W01', // Hedrick Washer 28
};
/** The demo API's own ids (e.g. a QR link to /m/demod01) open the linked machine. */
const ALIASES: Record<string, string> = {
  demod01: 'hs-33',
  'demo-room:D01': 'hs-33',
  demow01: 'hs-28',
  'demo-room:W01': 'hs-28',
};
const resolve = (id: string) => ALIASES[id] ?? id;

interface CReport {
  reportId: string;
  machineId: string;
  createdAt: string;
  issueType: string;
}

const HOUR = 3_600_000;
/** v2: a report in the last 48h means Caution; older and unconfirmed means Unconfirmed. */
const CAUTION_FOR = 48 * HOUR;
/** Reports stop counting after this, since nobody can clear them on that server. */
const FADE_AFTER = 14 * 24 * HOUR;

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
const time = (r: CReport) => new Date(r.createdAt).getTime();
const confidence = (n: number): 1 | 2 | 3 => (n >= 10 ? 3 : n >= 3 ? 2 : 1);

// "Works now" / Dry ratings that cleared a linked machine on this device.
const CLEARED_KEY = 'bl-infra-demo-cleared';
function readCleared(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(CLEARED_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}
function markCleared(id: string) {
  try {
    localStorage.setItem(CLEARED_KEY, JSON.stringify({ ...readCleared(), [id]: Date.now() }));
  } catch {
    /* ignore */
  }
}

interface Live {
  status: MachineStatus;
  open: CReport[];
}

export function createInfraDemoApi(baseUrl: string): Api {
  const call = createCaller(baseUrl);
  const mock = createMockApi();
  const cache = new Map<string, { at: number; value: Promise<CReport[]> }>();

  /** The demo API's reports for a machine, newest first. Cached 10 s (its throttle is 5 req/s). */
  function reportsOf(target: string): Promise<CReport[]> {
    const hit = cache.get(target);
    if (hit && Date.now() - hit.at < 10_000) return hit.value;
    const value = call<{ items: CReport[] }>('GET', `/machines/${encodeURIComponent(target)}/reports?limit=100`).then(({ items }) =>
      [...items].sort((a, b) => time(b) - time(a)),
    );
    cache.set(target, { at: Date.now(), value });
    value.catch(() => cache.delete(target));
    return value;
  }

  /** Status of a linked machine from the server's reports; null for fake-data machines. */
  async function live(id: string): Promise<Live | null> {
    const target = LINKS[id];
    if (!target) return null;
    const now = Date.now();
    const cleared = readCleared()[id] ?? 0;
    const open = (await reportsOf(target)).filter((r) => now - time(r) < FADE_AFTER && time(r) > cleared);
    if (!open.length) return { status: 'working', open };
    return { status: now - time(open[0]) < CAUTION_FOR ? 'caution' : 'unconfirmed', open };
  }

  const overlay = <T extends MachineSummary>(m: T, l: Live): T => ({
    ...m,
    status: l.status,
    topReason: l.open[0] ? (REASON_FOR[l.open[0].issueType] ?? 'something_else') : null,
    openReports: l.open.length,
  });

  async function room(roomId: string): Promise<RoomDetail> {
    const r = await mock.room(roomId);
    const machines = await Promise.all(
      r.machines.map(async (m) => {
        const l = await live(m.id);
        return l ? overlay(m, l) : m;
      }),
    );
    const now = Date.now();
    const count = (type: 'washer' | 'dryer') => {
      const all = machines.filter((m) => m.type === type);
      const working = all.filter((m) => m.status === 'working');
      return {
        total: all.length,
        working: working.length,
        free: working.filter((m) => !(m.inUseUntil && new Date(m.inUseUntil).getTime() > now)).length,
      };
    };
    return { ...r, machines, washers: count('washer'), dryers: count('dryer') };
  }

  /** After a local "Works now" or rating, clear the linked machine if the fake data says it's fixed. */
  async function syncCleared(id: string) {
    if (LINKS[id] && (await mock.machine(id)).status === 'working') markCleared(id);
  }

  return {
    async rooms() {
      const rooms = await mock.rooms();
      const linkedRooms = new Set((await Promise.all(Object.keys(LINKS).map((id) => mock.machine(id)))).map((m) => m.roomId));
      return Promise.all(
        rooms.map(async (r) => {
          if (!linkedRooms.has(r.id)) return r;
          const { id, name, washers, dryers } = await room(r.id);
          return { id, name, washers, dryers };
        }),
      );
    },

    room,

    async machine(rawId): Promise<MachineDetail> {
      const id = resolve(rawId);
      const d = await mock.machine(id);
      const l = await live(id);
      if (!l) return d;
      const problems: RecentReport[] = l.open.map((r) => ({
        id: r.reportId,
        kind: 'problem',
        reason: REASON_FOR[r.issueType] ?? 'something_else',
        setting: null,
        extraMin: null,
        at: r.createdAt,
        sameCount: 0,
      }));
      const byDay = new Map<string, number>();
      for (const r of l.open) {
        const day = new Date(r.createdAt).toISOString().slice(0, 10);
        byDay.set(day, (byDay.get(day) ?? 0) + 1);
      }
      return {
        ...overlay(d, l),
        statusUpdatedAt: l.open[0]?.createdAt ?? d.statusUpdatedAt,
        lastReportAt: l.open[0]?.createdAt ?? null,
        confidence: confidence(l.open.length),
        openReportId: l.open[0]?.reportId ?? null,
        history: d.history.map((h) => ({ ...h, problem: h.problem + (byDay.get(h.date) ?? 0) })),
        recentReports: [...problems, ...d.recentReports.filter((r) => r.kind === 'worked')]
          .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
          .slice(0, 4),
      };
    },

    async report(rawId, body) {
      const id = resolve(rawId);
      const target = LINKS[id];
      if (!target) return mock.report(id, body);
      // The server takes only { issueType }: setting, extra time and details stay local.
      const res = await call<CReport>('POST', `/machines/${encodeURIComponent(target)}/reports`, { issueType: ISSUE_FOR[body.reason] });
      cache.delete(target);
      await mock.report(id, body); // keeps the local setting stats and "Works now" count in step
      return { reportId: res.reportId };
    },

    async confirm(rawId, body) {
      const id = resolve(rawId);
      const target = LINKS[id];
      if (!target) return mock.confirm(id, body);
      if (body.kind === 'works_now') {
        await mock.confirm(id, body);
        await syncCleared(id);
        return { status: (await live(id))!.status };
      }
      // "Same here" and "Still broken" become one more report of the same kind.
      const latest = (await reportsOf(target))[0];
      await call('POST', `/machines/${encodeURIComponent(target)}/reports`, { issueType: latest?.issueType ?? 'OTHER' });
      cache.delete(target);
      await mock.confirm(id, body);
      return { status: 'caution' };
    },

    async outcome(rawId, body) {
      const id = resolve(rawId);
      const res = await mock.outcome(id, body);
      await syncCleared(id);
      return res;
    },

    async recommendations(body) {
      const recs = await mock.recommendations(body);
      for (const id of Object.keys(LINKS)) {
        const l = await live(id);
        if (!l) continue;
        const problem = recs.problems.find((p) => p.machineId === id);
        if (l.status === 'working') {
          recs.problems = recs.problems.filter((p) => p.machineId !== id);
        } else {
          recs.washers = recs.washers.filter((p) => p.machineId !== id);
          recs.dryers = recs.dryers.filter((p) => p.machineId !== id);
          if (problem) problem.status = l.status;
          else {
            const m = await mock.machine(id);
            const needed = m.type === 'washer' ? body.load.need !== 'dry' : body.load.need !== 'wash';
            if (m.roomId === body.roomId && needed) recs.problems.push({ machineId: id, number: m.number, type: m.type, status: l.status });
          }
        }
      }
      return recs;
    },

    clothesTips: (body) => mock.clothesTips({ ...body, machineId: resolve(body.machineId) }),
    startLoad: (body) => mock.startLoad({ ...body, machineId: resolve(body.machineId) }),
    updateLoad: (loadId, body) => mock.updateLoad(loadId, body),
    loads: () => mock.loads(),
    saveDevice: (body) => mock.saveDevice(body),
  };
}

/** Demo buttons: the fake data's, plus forgetting local "Works now" clears. */
export const infraDemoControls = {
  reset() {
    mockControls.reset();
    try {
      localStorage.removeItem(CLEARED_KEY);
    } catch {
      /* ignore */
    }
  },
  finishSoon: mockControls.finishSoon,
};

