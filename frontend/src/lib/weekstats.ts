// The "This week" tiles on My loads, computed from this browser's own timers.
//
// Definitions (keep the UI label "This week" in sync with these):
// - This week = the current calendar week in the user's local time, Monday 00:00 up to now.
// - A load counts when its timer FINISHED this week (not when it started, not when it was rated).
//   Finished loads are the S.history entries (rated or dismissed) plus done timers still waiting
//   in S.loads for a rating. Cancelled timers are removed from S.loads and never reach history,
//   and running timers are not finished yet, so neither counts.
// - Dry 1st try = dryer loads rated 'dry' with no time added while the timer ran, out of the dryer
//   loads that got a dryness rating (soaking, damp, dry or too hot). "Something else went wrong"
//   and unrated loads are not dryness ratings, so they are left out of both numbers.
// - Avg cycle = the mean actual timer length (finish minus start, including added time), in minutes.
// - Live mode only counts timers on API machines (history.live / load.scope), so the seeded sample
//   history never shows up as real numbers.
import type { Load, LoadHistoryItem, Rating } from '../types';

export interface WeekStats {
  /** Timers finished this week. */
  loads: number;
  /** Dryer loads rated dry with no added time. */
  dryFirst: number;
  /** Dryer loads with a dryness rating; 0 means there is nothing to show. */
  dryRated: number;
  /** Average timer length in whole minutes, or null with no finished loads. */
  avgMin: number | null;
}

const M = 60e3;
const DRYNESS: readonly Rating[] = ['soaking', 'damp', 'dry', 'hot'];

/** Monday 00:00 local time of the week containing t. */
export function weekStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

interface Finished { kind: Load['kind']; endedAt: number; ms: number; rating?: Rating; addedMin: number }

const fromHistory = (h: LoadHistoryItem): Finished => ({
  kind: h.kind,
  endedAt: h.endedAt ?? h.at,
  ms: h.startedAt != null && h.endedAt != null ? h.endedAt - h.startedAt : h.minutes * M,
  rating: h.rating,
  addedMin: h.addedMin || 0,
});

const fromLoad = (l: Load): Finished => ({
  kind: l.kind,
  endedAt: l.doneAt ?? l.endsAt,
  ms: l.endsAt - l.startedAt,
  addedMin: l.addedMin || 0,
});

export function weekStats(history: readonly LoadHistoryItem[], loads: readonly Load[], t: number, opts: { liveOnly?: boolean } = {}): WeekStats {
  const from = weekStart(t);
  const all = [
    ...history.filter(h => !opts.liveOnly || h.live).map(fromHistory),
    ...loads.filter(l => l.done && (!opts.liveOnly || l.scope)).map(fromLoad),
  ];
  const week = all.filter(f => f.endedAt >= from && f.endedAt <= t);
  const rated = week.filter(f => f.kind === 'dryer' && f.rating && DRYNESS.includes(f.rating));
  const dryFirst = rated.filter(f => f.rating === 'dry' && !f.addedMin).length;
  const avgMin = week.length ? Math.round(week.reduce((sum, f) => sum + Math.max(0, f.ms), 0) / week.length / M) : null;
  return { loads: week.length, dryFirst, dryRated: rated.length, avgMin };
}
