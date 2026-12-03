// What students reported on one machine, for the clothes-tips prompt, and the cache key for
// repeat questions. Pure functions; the handler does the DynamoDB reads and writes.
import { createHash } from 'node:crypto';

export const EVIDENCE_DAYS = 30, PROBLEM_DAYS = 7, CACHE_SECONDS = 86400;
const DAY_MS = 86400000;

/** Report settings → the tips API's heat names (dryer reports say low_heat, tips say low). */
const HEAT = {
  washer: { cold: 'cold', warm: 'warm', hot: 'hot', delicate: 'delicate' },
  dryer: { low_heat: 'low', medium_heat: 'medium', high_heat: 'high', no_heat: 'none' },
};

/**
 * Counts from a machine's reports: "worked fine" per setting over 30 days, problems over 7 days.
 * Reports the student undid are left out. Returns null when there is nothing to tell the model.
 */
export function summarize(type, reports, now = Date.now()) {
  const sinceWorked = now - EVIDENCE_DAYS * DAY_MS, sinceProblem = now - PROBLEM_DAYS * DAY_MS;
  const workedFine = {}, problems = {};
  for (const r of reports) {
    const at = Date.parse(r.createdAt);
    if (r.undoneAt || !Number.isFinite(at) || at < sinceWorked) continue;
    if (r.outcome === 'worked_fine') {
      const heat = HEAT[type]?.[r.setting];
      if (heat) workedFine[heat] = (workedFine[heat] || 0) + 1;
    } else if (r.outcome === 'problem' && at >= sinceProblem) {
      for (const s of Array.isArray(r.symptoms) && r.symptoms.length ? r.symptoms : r.symptom ? [r.symptom] : []) {
        if (typeof s === 'string' && /^[a-z_]{1,40}$/.test(s)) problems[s] = (problems[s] || 0) + 1;
      }
    }
  }
  if (!Object.keys(workedFine).length && !Object.keys(problems).length) return null;
  return { days: EVIDENCE_DAYS, workedFineBySetting: sorted(workedFine), problemsReportedLast7Days: sorted(problems) };
}
const sorted = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

/**
 * Cache key for a question, or null when it shouldn't be cached. Only tag-only questions are
 * cached, so nothing a student typed is ever stored. Same machine type, tags, shrink preference
 * and report counts give the same prompt, so they can share an answer.
 */
export function cacheKey(type, input, evidence) {
  if (input.text.trim()) return null;
  const chips = [...input.chips].map(c => c.trim()).sort();
  return createHash('sha256').update(JSON.stringify({ v: 1, type, chips, avoid: input.avoidShrinking, evidence })).digest('hex');
}

/** Fills the answer's student counts for the chosen setting from the real reports (never from the model). */
export function withEvidence(tips, evidence) {
  const n = evidence?.workedFineBySetting?.[tips.setting] ?? 0;
  return { ...tips, worked: n, loads: n };
}
