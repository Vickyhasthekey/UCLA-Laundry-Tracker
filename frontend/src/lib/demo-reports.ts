// Demo data for presentations: 1,000 generated reports, shown only when the site is opened at /demo
// (and then in the same browser tab, e.g. /admin, until turned off). Nothing is sent to the server:
// the reports are merged into what the API returns, in this browser only. Same reports on every load.
import type { Report } from './reporting-api';
import type { StaffReport } from './staff';
import { settings } from './settings';
import { S } from '../store';
import { HED } from '../data/sample';
import type { Status } from '../types';

export const DEMO_REPORTS = 1000;
const KEY = 'laundry-demo-reports', DAY = 864e5;

/** On with the room's Demo switch (S.demoNotice), on /demo, and for the rest of a tab that opened /demo. */
export function demoReportsOn(): boolean {
  if (S.demoNotice) return true;
  try {
    if (location.pathname.replace(/\/+$/, '') === '/demo') { sessionStorage.setItem(KEY, '1'); return true; }
    return sessionStorage.getItem(KEY) === '1';
  } catch { return false; }
}
export function turnOffDemoReports() { try { sessionStorage.removeItem(KEY); } catch { /* private mode */ } }

/** The status Hedrick's sample colors show for a machine number (the Demo switch's overlay), as a report status. */
export type DemoWant = 'working' | 'caution' | 'out';
const WANT: Partial<Record<Status, DemoWant>> = { free: 'working', working: 'working', inuse: 'working', caution: 'caution', review: 'caution', unconfirmed: 'caution', out: 'out' };
export const demoWant = (m: { room: string; num?: number }): DemoWant | undefined =>
  m.room === 'hedrick-summit' && m.num && HED[m.num] ? WANT[HED[m.num]] : undefined;

const SETTINGS = { dryer: [['medium_heat', 45], ['low_heat', 30], ['high_heat', 20], ['no_heat', 5]], washer: [['cold', 45], ['warm', 30], ['hot', 15], ['delicate', 10]] } as const;
const SYMPTOMS = { dryer: ['no_heat', 'clothes_still_wet', 'wont_start', 'unusual_noise', 'overheating'], washer: ['wont_drain', 'wont_start', 'clothes_still_dirty', 'leaking', 'unusual_noise'] } as const;
const HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 20, 21, 21, 21, 22, 22, 23, 23, 0, 1];

/** Small seeded generator so the demo is the same on every load and every device. */
function rng(seed: number) { let s = seed >>> 0 || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }
function weighted<T extends readonly (readonly [string, number])[]>(r: () => number, list: T): T[number][0] {
  let x = r() * list.reduce((t, [, w]) => t + w, 0);
  for (const [v, w] of list) { if ((x -= w) < 0) return v; }
  return list[0][0];
}

export interface DemoReport extends StaffReport { demo: true }
let cache: { key: string; reports: DemoReport[] } | null = null;
/** Local changes staff made to demo reports (inbox status, removed), kept for this page load. */
export const demoEdits = new Map<string, Partial<Pick<StaffReport, 'adminStatus' | 'resolvedBy' | 'undoneAt' | 'fixedAt' | 'removedReason'>>>();
export const editDemo = (id: string, e: Partial<Pick<StaffReport, 'adminStatus' | 'resolvedBy' | 'undoneAt' | 'fixedAt' | 'removedReason'>>) => demoEdits.set(id, { ...demoEdits.get(id), ...e });

/** 1,000 reports over the last 30 days across these machines; a few machines are "lemons". */
export function demoReports(machines: { id: string; kind: 'washer' | 'dryer'; room: string; num?: number }[], now = Date.now()): DemoReport[] {
  if (!machines.length) return [];
  // All 1,000 fall inside the archive window (up to 30 days), so none are archived.
  const span = Math.max(1, Math.min(30, settings.archiveDays)), today = new Date(now); today.setHours(0, 0, 0, 0);
  const key = today.getTime() + ':' + span + ':' + machines.map(m => m.id + (demoWant(m) || '')).sort().join(',');
  if (cache?.key !== key) {
    // Each machine has its own seeded generator, so a report id always means the same report,
    // whatever order or set of machines the app has loaded.
    const list = [...machines].sort((a, b) => a.id.localeCompare(b.id));
    const seedOf = (id: string) => [...id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
    const weights = list.map(m => 0.4 + rng(seedOf(m.id) ^ 0x9e3779b9)() * 1.2), sum = weights.reduce((a, b) => a + b, 0);
    const counts = weights.map(w => Math.floor(DEMO_REPORTS * w / sum));
    for (let i = 0, left = DEMO_REPORTS - counts.reduce((a, b) => a + b, 0); left > 0; i = (i + 1) % counts.length, left--) counts[i]++;
    const out: DemoReport[] = [];
    list.forEach((m, i) => {
      const r = rng(seedOf(m.id)), lemon = r() < 0.12;
      for (let k = 0; k < counts[i]; k++) {
        const daysAgo = Math.min(span - 1, Math.floor(Math.pow(r(), 1.3) * span)), d = new Date(today); d.setDate(d.getDate() - daysAgo);
        d.setHours(HOURS[Math.floor(r() * HOURS.length)], Math.floor(r() * 60), 0, 0);
        const at = Math.min(d.getTime(), now - 60e3), problem = r() < (lemon ? 0.55 : 0.22);
        const age = (now - at) / DAY, fixed = problem && age > 2 && r() < 0.75, fixAt = fixed ? new Date(at + (2 + r() * 46) * 36e5).toISOString() : null;
        const status = !problem ? 'new' : fixed ? 'fixed' : age > 1 ? (r() < 0.5 ? 'sent_to_wash' : 'needs_check') : 'new';
        const sym = SYMPTOMS[m.kind];
        out.push({ demo: true, id: `demo-${m.id}-${k}`, machineCode: m.id, roomId: m.room, outcome: problem ? 'problem' : 'worked_fine',
          symptoms: problem ? [sym[Math.floor(r() * sym.length)]] : [], setting: problem ? null : weighted(r, SETTINGS[m.kind]),
          createdAt: new Date(at).toISOString(), undoneAt: fixAt, resolvedBy: fixed ? 'staff' : null, adminStatus: status, fixedAt: fixAt });
      }
      // Hedrick's sample colors: make the last 3 days tell the same story as the machine's color.
      const want = demoWant(m), mine = out.filter(x => x.machineCode === m.id);
      if (want && mine.length) {
        const recent = mine.filter(x => now - Date.parse(x.createdAt) < 72 * 36e5);
        for (const x of recent) Object.assign(x, { outcome: 'worked_fine', symptoms: [], setting: weighted(r, SETTINGS[m.kind]), undoneAt: null, resolvedBy: null, adminStatus: 'new', fixedAt: null });
        const fresh = [...mine].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, want === 'out' ? 3 : want === 'caution' ? 1 : 0);
        fresh.forEach((x, n) => { const sym = SYMPTOMS[m.kind];
          Object.assign(x, { outcome: 'problem', symptoms: [sym[(n + m.id.length) % sym.length]], setting: null, undoneAt: null, resolvedBy: null, adminStatus: n ? 'needs_check' : 'new', fixedAt: null,
            createdAt: new Date(now - (2 + n * 7 + r() * 5) * 36e5).toISOString() }); });
        if (want === 'out') recent.filter(x => !fresh.includes(x)).slice(0, Math.max(0, recent.length - 2)).forEach(x => Object.assign(x, { createdAt: new Date(now - (80 + r() * 200) * 36e5).toISOString() }));
      }
    });
    cache = { key, reports: out };
  }
  return cache.reports.map(x => demoEdits.has(x.id) ? { ...x, ...demoEdits.get(x.id) } : x);
}

/** A demo report as the student API would return it (only reports nobody undid). */
export const asPublic = (x: StaffReport): Report => ({ id: x.id, machineCode: x.machineCode, outcome: x.outcome, createdAt: x.createdAt,
  ...(x.outcome === 'problem' ? { symptoms: x.symptoms } : { setting: x.setting || undefined }) });
