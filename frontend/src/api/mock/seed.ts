import type {
  HistoryDay,
  MachineStatus,
  MachineType,
  MapSpot,
  ReportReason,
  Setting,
  SettingStat,
} from '../types';

// Fake data for building the UI before the API is live. It matches the
// Figma prototype: Hedrick Summit has 20 washers and 24 dryers, Dryer 33 is
// "Caution · Still wet · 6 reports", Washer 28 is unconfirmed, and so on.
// The real data (rooms, sticker numbers, WASH IDs) belongs in /data (Member B).

export interface MachineRow {
  id: string;
  roomId: string;
  number: number;
  type: MachineType;
  status: MachineStatus;
  statusUpdatedAt: number;
  inUseUntil: number | null;
  topReason: ReportReason | null;
  staffNote: string | null;
  washId: string;
  map: MapSpot | null;
  cycleMinutes: number;
  settings: SettingStat[];
  history: HistoryDay[];
  /** "Works now" answers and Dry/Clean ratings since the last problem report. */
  clearVotes: number;
}

export interface ReportRow {
  id: string;
  machineId: string;
  kind: 'problem' | 'worked';
  reason: ReportReason | null;
  setting: Setting | null;
  extraMin: number | null;
  at: number;
  sameCount: number;
  open: boolean;
  deviceId: string | null;
}

export interface LoadRow {
  id: string;
  deviceId: string;
  machineId: string;
  setting: Setting;
  extraMin: number;
  startedAt: number;
  endsAt: number;
  cancelled: boolean;
  rated: boolean;
  firstTry: boolean | null;
}

export interface DB {
  version: number;
  seededAt: number;
  rooms: { id: string; name: string; hasMap: boolean }[];
  machines: Record<string, MachineRow>;
  reports: ReportRow[];
  loads: LoadRow[];
}

export const DB_VERSION = 3;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Small deterministic random so the fake data is the same on every reload. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10_000) / 10_000;
  };
}

function hedrickSpot(n: number): MapSpot {
  const stackOf = (a: number) => (a % 2 === 1 ? `${a}/${a + 1}` : `${a - 1}/${a}`);
  const pos: MapSpot['pos'] = n % 2 === 1 ? 'top' : 'bottom';
  if (n >= 41) return { aisle: 3, side: 'block', stack: '41–44', pos: n <= 42 ? 'top' : 'bottom' };
  if (n <= 12) return { aisle: 1, side: n <= 6 ? 'left' : 'right', stack: stackOf(n), pos };
  if (n <= 24) return { aisle: 2, side: n <= 18 ? 'left' : 'right', stack: stackOf(n), pos };
  return { aisle: 3, side: n <= 30 ? 'left' : 'wall', stack: stackOf(n), pos };
}

function makeSettings(type: MachineType, r: () => number): SettingStat[] {
  const pick = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  if (type === 'dryer') {
    return [
      { setting: 'high', worked: pick(5, 8), loads: 8, extraMin: 0 },
      { setting: 'medium', worked: pick(5, 8), loads: 8, extraMin: 9 },
      { setting: 'low', worked: pick(2, 4), loads: 5, extraMin: 18 },
      { setting: 'none', worked: 0, loads: 0, extraMin: null },
    ];
  }
  return [
    { setting: 'hot', worked: pick(6, 8), loads: 8, extraMin: null, extraRinse: 0 },
    { setting: 'warm', worked: pick(11, 13), loads: 13, extraMin: null, extraRinse: 0 },
    { setting: 'cold', worked: pick(7, 9), loads: 9, extraMin: null, extraRinse: 1 },
    { setting: 'delicate', worked: 2, loads: 2, extraMin: null, extraRinse: 0 },
  ];
}

function makeHistory(type: MachineType, troubled: boolean, r: () => number, now: number): HistoryDay[] {
  const settings: Setting[] = type === 'dryer' ? ['high', 'medium', 'low', 'none'] : ['hot', 'warm', 'cold', 'delicate'];
  const days: HistoryDay[] = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now - i * DAY);
    const loads = Math.floor(r() * 5);
    const problem = loads > 0 && r() < (troubled && i < 3 ? 0.8 : 0.15) ? 1 : 0;
    const bySetting: HistoryDay['bySetting'] = {};
    for (const s of settings) {
      if (s === 'none' || r() > 0.45 || loads === 0) continue;
      bySetting[s] = problem && r() < 0.6 ? 'problem' : 'worked';
    }
    days.push({ date: d.toISOString().slice(0, 10), worked: loads - problem, problem, bySetting });
  }
  return days;
}

interface RoomPlan {
  id: string;
  prefix: string;
  name: string;
  washers: number;
  dryers: number;
  hasMap: boolean;
  /** number → status override */
  statuses: Record<number, [MachineStatus, ReportReason | null, number /* hours ago */]>;
  inUse: number[];
}

const PLANS: RoomPlan[] = [
  {
    id: 'hedrick-summit',
    prefix: 'hs',
    name: 'Hedrick Summit',
    washers: 20,
    dryers: 24,
    hasMap: true,
    statuses: {
      7: ['out_of_order', 'wont_start', 3],
      15: ['caution', 'too_hot', 2],
      18: ['under_review', 'took_payment', 1],
      28: ['unconfirmed', 'wont_start', 72],
      33: ['caution', 'still_wet', 5],
      36: ['caution', 'leaking_or_smells', 3],
      43: ['under_review', 'something_else', 30],
    },
    inUse: [4, 8, 14, 22, 26, 32, 38, 3, 9, 13, 21, 25, 29, 35, 37],
  },
  {
    id: 'rieber-hall',
    prefix: 'rh',
    name: 'Rieber Hall',
    washers: 16,
    dryers: 18,
    hasMap: false,
    statuses: { 2: ['caution', 'leaking_or_smells', 26], 5: ['out_of_order', 'wont_start', 50], 9: ['caution', 'still_wet', 4], 12: ['unconfirmed', 'took_payment', 80], 21: ['caution', 'too_hot', 6] },
    inUse: [1, 4, 6, 10, 13, 16, 19, 24, 27],
  },
  {
    id: 'sproul-hall',
    prefix: 'sp',
    name: 'Sproul Hall',
    washers: 12,
    dryers: 14,
    hasMap: false,
    statuses: { 3: ['caution', 'still_wet', 8], 10: ['under_review', 'wont_start', 20] },
    inUse: [2, 5, 8, 11, 14],
  },
  {
    id: 'de-neve-plaza',
    prefix: 'dn',
    name: 'De Neve Plaza',
    washers: 20,
    dryers: 22,
    hasMap: false,
    statuses: { 6: ['out_of_order', 'leaking_or_smells', 30], 17: ['caution', 'still_wet', 2], 31: ['unconfirmed', 'wont_start', 60] },
    inUse: [1, 2, 9, 12, 20, 23, 30, 35],
  },
  {
    id: 'dykstra-hall',
    prefix: 'dk',
    name: 'Dykstra Hall',
    washers: 10,
    dryers: 12,
    hasMap: false,
    statuses: { 4: ['caution', 'took_payment', 10], 15: ['caution', 'still_wet', 3] },
    inUse: [3, 7, 12],
  },
];

/** Odd numbers are dryers (top of the stack), even are washers; extras at the end. */
function typeOf(n: number, washers: number, dryers: number): MachineType {
  const paired = 2 * Math.min(washers, dryers);
  if (n <= paired) return n % 2 === 1 ? 'dryer' : 'washer';
  return washers > dryers ? 'washer' : 'dryer';
}

export function seed(now = Date.now()): DB {
  const machines: Record<string, MachineRow> = {};
  const reports: ReportRow[] = [];
  let rid = 1;
  const addReport = (r: Omit<ReportRow, 'id'>) => reports.push({ id: `r-${rid++}`, ...r });

  for (const plan of PLANS) {
    const total = plan.washers + plan.dryers;
    for (let n = 1; n <= total; n++) {
      const type = typeOf(n, plan.washers, plan.dryers);
      const r = rng(n * 7919 + plan.prefix.charCodeAt(0) * 131);
      const st = plan.statuses[n];
      const id = `${plan.prefix}-${n}`;
      const inUse = plan.inUse.includes(n) && !st;
      machines[id] = {
        id,
        roomId: plan.id,
        number: n,
        type,
        status: st ? st[0] : 'working',
        statusUpdatedAt: now - (st ? st[2] : 24 * 7) * HOUR,
        inUseUntil: inUse ? now + (6 + Math.floor(r() * 40)) * MIN : null,
        topReason: st ? st[1] : null,
        staffNote: null,
        washId: String(204100 + n + plan.prefix.charCodeAt(0) * 100).slice(0, 6),
        map: plan.hasMap ? hedrickSpot(n) : null,
        cycleMinutes: type === 'dryer' ? 45 : 32,
        settings: makeSettings(type, r),
        history: makeHistory(type, !!st, r, now),
        clearVotes: 0,
      };
      // A couple of "worked" ratings so every machine has recent activity.
      const s = machines[id].settings;
      addReport({ machineId: id, kind: 'worked', reason: null, setting: s[1].setting, extraMin: s[1].extraMin, at: now - (10 + Math.floor(r() * 30)) * HOUR, sameCount: 0, open: false, deviceId: null });
      if (st && st[1]) {
        addReport({ machineId: id, kind: 'problem', reason: st[1], setting: type === 'dryer' ? 'medium' : 'warm', extraMin: null, at: now - st[2] * HOUR, sameCount: Math.floor(r() * 3), open: true, deviceId: null });
      }
    }
  }

  // Dryer 33: exactly the data in the Figma file and the handoff doc.
  const d33 = machines['hs-33'];
  d33.settings = [
    { setting: 'high', worked: 6, loads: 8, extraMin: 0 },
    { setting: 'medium', worked: 7, loads: 8, extraMin: 9 },
    { setting: 'low', worked: 2, loads: 5, extraMin: 18 },
    { setting: 'none', worked: 0, loads: 0, extraMin: null },
  ];
  for (let i = reports.length - 1; i >= 0; i--) if (reports[i].machineId === 'hs-33') reports.splice(i, 1);
  addReport({ machineId: 'hs-33', kind: 'problem', reason: 'still_wet', setting: 'medium', extraMin: 9, at: now - 5 * HOUR, sameCount: 4, open: true, deviceId: null });
  addReport({ machineId: 'hs-33', kind: 'worked', reason: null, setting: 'high', extraMin: 0, at: now - 15 * HOUR, sameCount: 0, open: false, deviceId: null });
  addReport({ machineId: 'hs-33', kind: 'problem', reason: 'still_wet', setting: 'low', extraMin: null, at: now - 26 * HOUR, sameCount: 0, open: true, deviceId: null });
  addReport({ machineId: 'hs-33', kind: 'worked', reason: null, setting: 'medium', extraMin: 9, at: now - 50 * HOUR, sameCount: 0, open: false, deviceId: null });

  // Washer 12: the doc's washer example (Most loads: Warm wash · Normal).
  machines['hs-12'].settings = [
    { setting: 'hot', worked: 7, loads: 8, extraMin: null, extraRinse: 0 },
    { setting: 'warm', worked: 13, loads: 13, extraMin: null, extraRinse: 0 },
    { setting: 'cold', worked: 8, loads: 9, extraMin: null, extraRinse: 1 },
    { setting: 'delicate', worked: 2, loads: 2, extraMin: null, extraRinse: 0 },
  ];

  // Dryer 7 is out of order and sent to WASH.
  machines['hs-7'].staffNote = 'Technician coming Thursday';
  // Washer 28: one person already said "Works now"; a second clears it (rule: 2×).
  machines['hs-28'].clearVotes = 1;

  return {
    version: DB_VERSION,
    seededAt: now,
    rooms: PLANS.map((p) => ({ id: p.id, name: p.name, hasMap: p.hasMap })),
    machines,
    reports,
    loads: [],
  };
}

/** Four finished loads earlier this week for the "This week" stats on My loads. */
export function seedPastLoads(deviceId: string, now = Date.now()): LoadRow[] {
  const mk = (i: number, machineId: string, setting: Setting, extra: number, daysAgo: number, cycle: number, firstTry: boolean): LoadRow => {
    const startedAt = now - daysAgo * DAY - 3 * HOUR;
    return { id: `l-past-${i}`, deviceId, machineId, setting, extraMin: extra, startedAt, endsAt: startedAt + cycle * MIN, cancelled: false, rated: true, firstTry };
  };
  return [
    mk(1, 'hs-12', 'warm', 0, 1, 32, true),
    mk(2, 'hs-33', 'medium', 9, 1, 54, true),
    mk(3, 'hs-19', 'high', 0, 3, 60, false),
    mk(4, 'hs-27', 'medium', 18, 5, 63, true),
  ];
}
