// Sample data. Hedrick Summit matches the wireframes; the other rooms are made up.
// Used when VITE_API_BASE_URL is not set, and for every feature the API doesn't cover yet
// (timers, settings stats, admin).
import type { AdminReport, Heat, LoadHistoryItem, Issue, Kind, Machine, MachineReport, ReportKind, Room, Row, State, Status } from '../types';

// Room and machine ids follow the v2 handoff doc: rooms like "hedrick-summit",
// machines "<room prefix>-<number>" like "hs-33". The QR sticker for a machine is /m/<id>.
export const ROOMS: Room[] = [
  { id: 'hedrick-summit', name: 'Hedrick Summit', slug: 'hedrick-summit', hasMap: true },
  { id: 'rieber-hall', name: 'Rieber Hall', slug: 'rieber-hall' },
  { id: 'sproul-hall', name: 'Sproul Hall', slug: 'sproul-hall' },
  { id: 'de-neve-plaza', name: 'De Neve Plaza', slug: 'de-neve-plaza' },
  { id: 'dykstra-hall', name: 'Dykstra Hall', slug: 'dykstra-hall' },
];
export const HOME_DEFAULT = 'hedrick-summit';
const PREFIX: Record<string, string> = { 'hedrick-summit': 'hs', 'rieber-hall': 'rh', 'sproul-hall': 'sp', 'de-neve-plaza': 'dn', 'dykstra-hall': 'dk' };

export const HEATS: Record<Kind, [Heat, string][]> = {
  dryer: [['medium', 'Medium'], ['low', 'Low'], ['high', 'High'], ['none', 'No heat']],
  washer: [['warm', 'Warm'], ['cold', 'Cold'], ['hot', 'Hot'], ['delicate', 'Delicate']],
};
export const HEAT_LABEL: Record<Heat, string> = { high: 'High heat', medium: 'Medium heat', low: 'Low heat', none: 'No heat', hot: 'Hot', warm: 'Warm', cold: 'Cold', delicate: 'Delicate' };
export const EXTRAS: Record<Kind, [number, string][]> = { dryer: [[0, 'None'], [9, '+9 min'], [18, '+18 min'], [27, '+27 min']], washer: [[0, 'Normal']] }; // washers here have no extra-rinse option
export const BASE_MIN: Record<Kind, number> = { dryer: 39, washer: 31 };
export const HEAT_ORDER: Record<Kind, Heat[]> = { dryer: ['high', 'medium', 'low', 'none'], washer: ['hot', 'warm', 'cold', 'delicate'] };

/** Report reasons from the v2 handoff doc. */
export const PROBLEMS: Record<Kind, string[]> = {
  dryer: ['Still wet', 'Too hot', 'Won’t start', 'Took payment but didn’t run', 'Leaking or smells', 'Something else'],
  washer: ['Won’t start', 'Took payment but didn’t run', 'Leaking or smells', 'Something else'],
};
export const BROKEN = new Set(['Won’t start', 'Took payment but didn’t run', 'Leaking or smells']);

const H = 3600e3, M = 60e3, D = 24 * H;

// ---- Hedrick Summit, from the floor map wireframe ----
export const HED: Record<number, Status> = { 1: 'free', 2: 'free', 3: 'inuse', 4: 'inuse', 5: 'free', 6: 'free', 7: 'out', 8: 'inuse', 9: 'inuse', 10: 'free', 11: 'free', 12: 'free', 13: 'inuse', 14: 'inuse', 15: 'caution', 16: 'free', 17: 'free', 18: 'review', 19: 'free', 20: 'free', 21: 'inuse', 22: 'inuse', 23: 'free', 24: 'free', 25: 'inuse', 26: 'inuse', 27: 'free', 28: 'unconfirmed', 29: 'inuse', 30: 'free', 31: 'free', 32: 'inuse', 33: 'caution', 34: 'free', 35: 'free', 36: 'caution', 37: 'inuse', 38: 'inuse', 39: 'free', 40: 'free', 41: 'free', 42: 'free', 43: 'review', 44: 'inuse' };
const HED_LEFT: Record<number, number> = { 4: 18, 8: 4, 14: 31, 22: 9, 26: 26, 32: 12, 38: 40, 3: 22, 9: 35, 13: 8, 21: 41, 25: 15, 29: 27, 37: 3, 44: 19 };
export function hedLoc(n: number) {
  if (n > 40) return 'Corner stack';
  if (n <= 6) return 'Aisle 1 · left wall';
  if (n <= 12) return 'Aisle 1 · right side';
  if (n <= 18) return 'Aisle 2 · left side';
  if (n <= 24) return 'Aisle 2 · right side';
  if (n <= 30) return 'Aisle 3 · left side';
  return 'Aisle 3 · right wall';
}
export function hedStack(n: number) { if (n > 40) return 'Stack 41–44'; return n % 2 ? `Stack ${n}/${n + 1} · top` : `Stack ${n - 1}/${n} · bottom`; }

function rng(seed: number) { let s = seed * 9301 + 49297; return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; }; }
function rowsFor(kind: Kind, seed: number): Row[] {
  const r = rng(seed); const R = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  if (kind === 'dryer') {
    const hd = R(3, 8), md = R(5, 11), ld = R(1, 4);
    return [{ heat: 'high', extra: 0, n: hd - R(0, 2), d: hd }, { heat: 'medium', extra: r() < 0.5 ? 0 : 9, n: md - R(0, 1), d: md }, { heat: 'low', extra: 9, n: Math.max(0, ld - R(0, 2)), d: ld }, { heat: 'none', extra: 18, n: 0, d: 0 }];
  }
  const hd = R(3, 8), wd = R(8, 14), cd = R(4, 9), dd = R(0, 3);
  return [{ heat: 'hot', extra: 0, n: hd - R(0, 1), d: hd }, { heat: 'warm', extra: 0, n: wd - R(0, 1), d: wd }, { heat: 'cold', extra: 0, n: cd - R(0, 1), d: cd }, { heat: 'delicate', extra: 0, n: dd, d: dd }];
}
export const emptyRows = (kind: Kind): Row[] => HEAT_ORDER[kind].map(heat => ({ heat, extra: 0, n: 0, d: 0 }));

const ROWS: Record<string, Row[]> = {
  'hs-33': [{ heat: 'high', extra: 0, n: 6, d: 8 }, { heat: 'medium', extra: 9, n: 7, d: 8 }, { heat: 'low', extra: 18, n: 2, d: 5 }, { heat: 'none', extra: 0, n: 0, d: 0 }],
  'hs-12': [{ heat: 'hot', extra: 0, n: 7, d: 8 }, { heat: 'warm', extra: 0, n: 13, d: 13 }, { heat: 'cold', extra: 0, n: 8, d: 9 }, { heat: 'delicate', extra: 0, n: 2, d: 2 }],
  'hs-19': [{ heat: 'high', extra: 0, n: 8, d: 8 }, { heat: 'medium', extra: 0, n: 9, d: 10 }, { heat: 'low', extra: 9, n: 3, d: 4 }, { heat: 'none', extra: 18, n: 1, d: 1 }],
  'hs-4': [{ heat: 'hot', extra: 0, n: 7, d: 8 }, { heat: 'warm', extra: 0, n: 11, d: 12 }, { heat: 'cold', extra: 0, n: 8, d: 9 }, { heat: 'delicate', extra: 0, n: 2, d: 2 }],
  'hs-7': [{ heat: 'high', extra: 9, n: 4, d: 6 }, { heat: 'medium', extra: 9, n: 5, d: 7 }, { heat: 'low', extra: 18, n: 1, d: 3 }, { heat: 'none', extra: 0, n: 0, d: 0 }],
  'hs-10': [{ heat: 'hot', extra: 0, n: 7, d: 8 }, { heat: 'warm', extra: 0, n: 13, d: 13 }, { heat: 'cold', extra: 0, n: 8, d: 9 }, { heat: 'delicate', extra: 0, n: 2, d: 2 }],
  'hs-28': [{ heat: 'hot', extra: 0, n: 0, d: 0 }, { heat: 'warm', extra: 0, n: 2, d: 2 }, { heat: 'cold', extra: 0, n: 1, d: 1 }, { heat: 'delicate', extra: 0, n: 0, d: 0 }],
  'hs-41': [{ heat: 'high', extra: 0, n: 5, d: 7 }, { heat: 'medium', extra: 9, n: 8, d: 9 }, { heat: 'low', extra: 18, n: 2, d: 3 }, { heat: 'none', extra: 0, n: 0, d: 0 }],
};

let repSeq = 0;
function rep(kind: ReportKind, text: string, ago: number, same = 0): MachineReport { return { id: 'r' + (++repSeq).toString(36), kind, text, at: -ago, same, mine: false }; }
const REPORTS: Record<string, MachineReport[]> = {
  'hs-33': [rep('problem', 'Still wet · Medium · +9 min', 5 * H, 5), rep('worked', 'Worked · High', 15 * H), rep('problem', 'Still wet · Low', D, 1), rep('worked', 'Worked · Medium · +9 min', 2 * D)],
  'hs-12': [rep('worked', 'Worked · Warm', 40 * M, 2), rep('worked', 'Worked · Cold', 3 * H), rep('worked', 'Worked · Hot', 6 * H, 1), rep('worked', 'Worked · Warm', D)],
  'hs-19': [rep('worked', 'Worked · Medium', H, 1), rep('worked', 'Worked · High', 5 * H), rep('worked', 'Worked · Low · +9 min', D, 1), rep('worked', 'Worked · Medium', 2 * D)],
  'hs-4': [rep('worked', 'Worked · Warm', 2 * H, 1), rep('worked', 'Worked · Cold', 7 * H), rep('worked', 'Worked · Warm', D, 1), rep('worked', 'Worked · Hot', 3 * D)],
  'hs-7': [rep('broken', 'Won’t start', 2 * H, 2), rep('broken', 'Won’t start', 5 * H), rep('broken', 'Won’t start', D, 1), rep('worked', 'Worked · Medium', 3 * D)],
  'hs-10': [rep('worked', 'Fixed by staff', H, 1), rep('broken', 'Won’t start', D), rep('broken', 'Won’t start', 2 * D, 1), rep('worked', 'Worked · Warm', 4 * D)],
  'hs-28': [rep('broken', 'Reported broken', 3 * D)],
  'hs-18': [rep('broken', 'Took payment but didn’t run', H), rep('worked', 'Worked · Warm', D)],
  'hs-36': [rep('problem', 'Didn’t drain all the way', 3 * H, 1), rep('worked', 'Worked · Cold', 2 * D)],
  'hs-15': [rep('problem', 'Too hot · High', 4 * H, 1), rep('worked', 'Worked · Medium', D)],
  'hs-43': [rep('problem', 'Something else', D)],
};
const ISSUE: Record<string, Issue> = {
  'hs-33': { text: 'Still wet', count: 6, since: 5 * H },
  'hs-15': { text: 'Too hot', count: 2, since: 4 * H },
  'hs-36': { text: 'Didn’t drain all the way', count: 2, since: 3 * H },
  'hs-18': { text: 'Took payment but didn’t run', count: 1, since: H },
  'hs-43': { text: 'Something else', count: 1, since: D },
  'hs-7': { text: 'Won’t start', count: 3, since: 2 * H },
  'hs-28': { text: 'Reported broken', count: 1, since: 3 * D },
};
const NOTES: Record<string, string> = { 'hs-7': 'Technician coming Thu', 'hs-18': 'Staff are checking', 'hs-43': 'Staff are checking' };

interface Extra { loc?: string; stack?: string; issue?: Issue | null; note?: string; left?: number | null }

// Times are stored as offsets here and turned into timestamps in seed().
function machine(room: string, kind: Kind, num: number, status: Status, extra: Extra = {}): Machine & { left: number | null; fixedAgo: number | null; updatedAgo: number } {
  const id = `${PREFIX[room]}-${num}`, key = id, hed = room === HOME_DEFAULT;
  return {
    id, room, kind, num, code: id, status, loc: extra.loc || 'Main row', stack: extra.stack || null,
    rows: ROWS[key] || rowsFor(kind, num * 7 + room.length),
    reports: (REPORTS[key] || [rep('worked', `Worked · ${kind === 'dryer' ? 'Medium' : 'Warm'}`, (2 + num % 5) * H)]).map(r => ({ ...r })),
    issue: ISSUE[key] ? { ...ISSUE[key] } : (extra.issue || null), note: NOTES[key] || extra.note || '',
    left: HED_LEFT[num] && hed ? HED_LEFT[num] : (extra.left || null),
    fixedAgo: key === 'hs-10' ? H : null, was: key === 'hs-10' ? 'won’t start' : null,
    loads2w: 14 + (num * 5) % 19, updatedAgo: ((num * 37) % 300) * M, updatedAt: 0, endsAt: null,
  };
}

type Spec = [Status, string?, string?];
/** Odd numbers are dryers (top of the stack), even are washers; extras at the end. */
function other(room: string, washers: Spec[], dryers: Spec[]) {
  const out: ReturnType<typeof machine>[] = [];
  const paired = 2 * Math.min(washers.length, dryers.length);
  let w = 0, d = 0;
  for (let n = 1; n <= washers.length + dryers.length; n++) {
    const kind: Kind = n <= paired ? (n % 2 ? 'dryer' : 'washer') : (washers.length > dryers.length ? 'washer' : 'dryer');
    const i = kind === 'washer' ? w++ : d++;
    const [st, issue, note] = kind === 'washer' ? washers[i] : dryers[i];
    out.push(machine(room, kind, n, st, { loc: `Row ${n <= 4 ? 1 : 2} · ${kind}s`, issue: issue ? { text: issue, count: 1, since: 5 * H } : null, note: note || '', left: st === 'inuse' ? (kind === 'washer' ? 12 : 14) + i * 7 : null }));
  }
  return out;
}

export function seed(now: number): State {
  const raw: ReturnType<typeof machine>[] = [];
  for (let n = 1; n <= 44; n++) { const kind: Kind = (n <= 40 && n % 2 === 0) ? 'washer' : 'dryer'; raw.push(machine(HOME_DEFAULT, kind, n, HED[n], { loc: hedLoc(n), stack: hedStack(n) })); }
  raw.push(...other('rieber-hall', [['free'], ['out', 'Leaking or smells', 'Sent to WASH'], ['free'], ['review', 'Took payment but didn’t run', 'Staff are checking']], [['free'], ['free'], ['inuse'], ['free']]));
  raw.push(...other('sproul-hall', [['free'], ['inuse'], ['out', 'Won’t start', 'Technician coming Fri'], ['free']], [['free'], ['inuse'], ['free']]));
  raw.push(...other('de-neve-plaza', [['free'], ['free'], ['inuse'], ['free'], ['out', 'Didn’t drain', 'Sent to WASH'], ['free']], [['free'], ['inuse'], ['free'], ['free']]));
  raw.push(...other('dykstra-hall', [['free'], ['inuse'], ['free'], ['free']], [['free'], ['free'], ['inuse'], ['free']]));
  const machines: Machine[] = raw.map(({ left, fixedAgo, updatedAgo, ...m }) => {
    const endsAt = m.status === 'inuse' ? now + (left || 20) * M : null;
    return {
      ...m,
      reports: m.reports.map(r => ({ ...r, at: now + r.at })),
      issue: m.issue ? { ...m.issue, since: now - m.issue.since } : null,
      endsAt,
      startedAt: endsAt ? endsAt - BASE_MIN[m.kind] * M - (m.kind === 'dryer' ? 9 * M : 0) : null,
      fixedAt: fixedAgo ? now - fixedAgo : null,
      updatedAt: now - updatedAgo,
    };
  });
  const adminReports: AdminReport[] = [
    { id: 'a1', machineId: 'hs-33', problem: 'Still wet', details: 'Medium heat plus 9 minutes and my hoodies were still damp.', at: now - 25 * M, status: 'New' },
    { id: 'a2', machineId: 'hs-18', problem: 'Took payment but didn’t run', details: 'Tapped start, got charged, nothing happened.', at: now - H, status: 'Needs a check' },
    { id: 'a3', machineId: 'hs-7', problem: 'Won’t start', details: '', at: now - 3 * H, status: 'Sent to WASH' },
    { id: 'a4', machineId: 'rh-4', problem: 'Leaking or smells', details: 'Puddle under the door after the cycle.', at: now - D - 2 * H, status: 'Sent to WASH' },
    { id: 'a5', machineId: 'hs-43', problem: 'Something else', details: 'Display shows an error code.', at: now - D - 5 * H, status: 'Needs a check' },
  ];
  const history: LoadHistoryItem[] = [
    { kind: 'dryer', machineId: 'hs-33', rating: 'dry', minutes: 48, at: now - 1 * D },
    { kind: 'dryer', machineId: 'hs-19', rating: 'dry', minutes: 57, at: now - 2 * D },
    { kind: 'dryer', machineId: 'hs-41', rating: 'damp', minutes: 48, at: now - 3 * D },
    { kind: 'dryer', machineId: 'hs-19', rating: 'dry', minutes: 55, at: now - 5 * D },
  ];
  return {
    v: 5, machines, adminReports, history, loads: [], home: null, viewRoom: HOME_DEFAULT, kindTab: 'washer', view: 'grid',
    load: null, lastLoad: { need: 'Wash + dry', thick: 'Thick', fabric: 'Cotton', full: 'Full', colors: 'Mixed', avoid: false },
    watch: {}, prefs: { cycleDone: true, fixed: true }, clock: 0, admin: { signedIn: false }, notices: [], liveRooms: [], source: 'sample',
  };
}
