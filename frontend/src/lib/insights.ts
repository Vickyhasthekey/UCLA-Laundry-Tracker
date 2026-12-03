// Numbers for the admin Insights page, computed in the browser from the staff report feed
// (GET /admin/reports, up to 30 days) and the machines already loaded. Pure functions, no I/O.
import { CHOICES } from './reporting-api';
import type { AdminStatus, Machine } from '../types';

/** One student report, as the Insights page needs it. */
export interface Fact {
  id: string; machineId: string; roomId: string; at: number;
  problem: boolean;        // false = "worked fine"
  labels: string[];        // problem names, e.g. "Won’t start"
  status: AdminStatus;
  byStudent: boolean;      // the student undid it: a mistake, left out of every count
  fixedAt?: number | null; // when staff fixed it (Mark fixed or moved to Fixed)
  removed?: boolean;       // staff removed it (spam, duplicate…): left out of every count
  setting?: string | null; // what a "worked fine" report used
  removedReason?: string | null;
  archived?: boolean;      // older than the archive window: left out of every count
}

export const DAY = 864e5;
/** The feed holds 30 days, so a range can compare with the one before it only up to 15 days. */
export const FEED_DAYS = 30;
export const RANGES = [7, 14, 30] as const;

const PROBLEMS = [...CHOICES.washer.problem, ...CHOICES.dryer.problem] as readonly (readonly [string, string])[];
export const problemLabel = (code: string) => PROBLEMS.find(([k]) => k === code)?.[1] || code.replace(/_/g, ' ');

export function startOfDay(t: number) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
/** Local midnight `days` calendar days before today's; DST-safe (setDate, not 24 h steps). */
function dayStart(now: number, back: number) { const d = new Date(startOfDay(now)); d.setDate(d.getDate() - back); return d.getTime(); }

/** Reports from the last `days` calendar days (today included), in one room or all. */
export function inRange(facts: Fact[], days: number, room: string, now: number, offset = 0) {
  const from = dayStart(now, days - 1 + offset), to = offset ? dayStart(now, offset - 1) : Infinity;
  return facts.filter(f => !f.byStudent && !f.removed && !f.archived && f.at >= from && f.at < to && (room === 'all' || f.roomId === room));
}

/** Problem reports in the range before this one, or null when the feed doesn't reach back that far. */
export function previousProblems(facts: Fact[], days: number, room: string, now: number) {
  return days * 2 > FEED_DAYS ? null : inRange(facts, days, room, now, days).filter(f => f.problem).length;
}

export interface DayCount { day: number; problems: number; worked: number }
export function perDay(facts: Fact[], days: number, now: number): DayCount[] {
  const out = Array.from({ length: days }, (_, i) => ({ day: dayStart(now, days - 1 - i), problems: 0, worked: 0 }));
  for (const f of facts) {
    const i = out.findIndex((d, k) => f.at >= d.day && (k === days - 1 || f.at < out[k + 1].day));
    if (i >= 0) out[i][f.problem ? 'problems' : 'worked']++;
  }
  return out;
}

/** Problems by name, most reported first. A report with two problems counts once for each. */
export function topProblems(facts: Fact[]) {
  const n = new Map<string, number>();
  for (const f of facts) if (f.problem) for (const l of f.labels.length ? f.labels : ['Problem reported']) n.set(l, (n.get(l) || 0) + 1);
  return [...n].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

/** Machines with the most problem reports. */
export function topMachines(facts: Fact[], k = 8) {
  const n = new Map<string, { machineId: string; value: number; last: number }>();
  for (const f of facts) if (f.problem) {
    const e = n.get(f.machineId) || { machineId: f.machineId, value: 0, last: 0 };
    e.value++; e.last = Math.max(e.last, f.at); n.set(f.machineId, e);
  }
  return [...n.values()].sort((a, b) => b.value - a.value || b.last - a.last).slice(0, k);
}

/** Every report (problem or not) by hour of the day: a stand-in for when people do laundry. */
export function byHour(facts: Fact[]) {
  const h = Array<number>(24).fill(0);
  for (const f of facts) h[new Date(f.at).getHours()]++;
  return h;
}

export type Bucket = 'working' | 'look' | 'out' | 'none';
export function bucket(m: Pick<Machine, 'status'>): Bucket {
  return m.status === 'out' ? 'out' : ['caution', 'review', 'unconfirmed'].includes(m.status) ? 'look' : m.status === 'unknown' ? 'none' : 'working';
}
export function roomStatus(machines: Machine[], roomId: string) {
  const ms = machines.filter(m => m.room === roomId), c = { working: 0, look: 0, out: 0, none: 0 };
  for (const m of ms) c[bucket(m)]++;
  return { ...c, total: ms.length, checked: ms.filter(m => m.verified).length };
}

/** Median time from report to fix, over problem reports that staff fixed. Null when none are fixed. */
export function timeToFix(facts: Fact[]) {
  const t = facts.filter(f => f.problem && f.fixedAt && f.fixedAt >= f.at).map(f => f.fixedAt! - f.at).sort((a, b) => a - b);
  if (!t.length) return null;
  const mid = t.length >> 1;
  return { median: t.length % 2 ? t[mid] : (t[mid - 1] + t[mid]) / 2, count: t.length };
}
/** "45 min", "5 h", "2 d 4 h". */
export function duration(ms: number) {
  const min = Math.round(ms / 60e3);
  if (min < 60) return `${Math.max(1, min)} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24), rh = h % 24;
  return rh ? `${d} d ${rh} h` : `${d} d`;
}

/** Clean axis maximum and step: 1, 2 or 5 times a power of ten, at most 4 steps. */
export function niceScale(max: number) {
  if (max <= 0) return { top: 1, step: 1 };
  for (let p = 1; ; p *= 10) for (const s of [1, 2, 5]) { const step = s * p; if (Math.ceil(max / step) <= 4) return { top: Math.ceil(max / step) * step, step }; }
}
