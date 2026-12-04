// /demo: 1,000 generated reports merged in this browser only; moderation (remove / restore).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.fn();
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }));
let path = '/demo';
beforeEach(() => {
  vi.resetModules(); vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test'); path = '/demo';
  vi.stubGlobal('localStorage', mem()); vi.stubGlobal('sessionStorage', mem()); vi.stubGlobal('fetch', fetchMock); fetchMock.mockReset();
  vi.stubGlobal('location', { get pathname() { return path; }, origin: 'https://site.example', search: '', hash: '' });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const machines = Array.from({ length: 44 }, (_, i) => ({ id: `hs-${i + 1}`, kind: (i % 2 ? 'washer' : 'dryer') as 'washer' | 'dryer', room: 'hedrick-summit' }));

describe('generated demo reports', () => {
  it('are exactly 1,000, the same every time, within 30 days, with settings and problems that fit the machine', async () => {
    const { demoReports } = await import('../src/lib/demo-reports');
    const now = Date.parse('2026-12-03T20:00:00Z'), a = demoReports(machines, now), b = demoReports(machines, now);
    expect(a).toHaveLength(1000); expect(a.map(x => x.id)).toEqual(b.map(x => x.id));
    expect(new Set(a.map(x => x.id)).size).toBe(1000);
    expect(a.every(x => now - Date.parse(x.createdAt) <= 31 * 864e5 && Date.parse(x.createdAt) < now)).toBe(true);
    const dryer = new Set(['low_heat', 'medium_heat', 'high_heat', 'no_heat']), washer = new Set(['cold', 'warm', 'hot', 'delicate']);
    for (const x of a.filter(x => x.outcome === 'worked_fine')) expect((machines.find(m => m.id === x.machineCode)!.kind === 'dryer' ? dryer : washer).has(x.setting!)).toBe(true);
    const worked = a.filter(x => x.outcome === 'worked_fine').length;
    expect(worked / 1000).toBeGreaterThan(0.6); expect(worked / 1000).toBeLessThan(0.85);
    const fixed = a.filter(x => x.adminStatus === 'fixed');
    expect(fixed.length).toBeGreaterThan(20); expect(fixed.every(x => x.fixedAt && x.fixedAt === x.undoneAt && x.fixedAt > x.createdAt)).toBe(true);
  });
  it('keep the same content per id when the machine list changes order or size', async () => {
    const { demoReports } = await import('../src/lib/demo-reports');
    const now = Date.parse('2026-12-03T20:00:00Z');
    const a = new Map(demoReports(machines, now).map(x => [x.id, x]));
    const b = demoReports([...machines].reverse(), now);
    expect(b.every(x => JSON.stringify(x) === JSON.stringify(a.get(x.id)))).toBe(true);
    const c = demoReports([...machines, { id: 'rd-1', kind: 'washer', room: 'r-demo' }], now);
    expect(c).toHaveLength(1000);
    expect(c.filter(x => x.machineCode === 'hs-5').slice(0, 5).map(x => JSON.stringify(x))).toEqual([...a.values()].filter(x => x.machineCode === 'hs-5').slice(0, 5).map(x => JSON.stringify(x)));
  });
  it('are on for /demo and the rest of that tab, and off elsewhere until then', async () => {
    const d = await import('../src/lib/demo-reports');
    path = '/'; expect(d.demoReportsOn()).toBe(false);
    path = '/demo'; expect(d.demoReportsOn()).toBe(true);
    path = '/admin'; expect(d.demoReportsOn()).toBe(true);
    d.turnOffDemoReports(); expect(d.demoReportsOn()).toBe(false);
  });
  it('fill a machine’s What worked counts on /demo, never sending anything', async () => {
    const { S } = await import('../src/store');
    S.machines = machines.map(m => ({ ...S.machines[0], ...m, code: m.id, num: Number(m.id.slice(3)), live: true }));
    fetchMock.mockImplementation(() => json({ machine: { code: 'hs-2', roomId: 'hedrick-summit', label: 'Washer 2', type: 'washer', status: 'works', reason: '', lastReportAt: null }, recentReports: [] }));
    const { reportingAdapter } = await import('../src/lib/reporting-adapter');
    const d = await reportingAdapter.machine('hs-2');
    expect(d.reportCount).toBeGreaterThan(5); expect(d.recentReports.length).toBeLessThanOrEqual(20);
    expect(d.settings.reduce((t, s) => t + s.worked, 0)).toBeGreaterThan(0);
    expect(fetchMock.mock.calls.every(([, i]) => !i?.method || i.method === 'GET')).toBe(true);
    path = '/'; sessionStorage.removeItem('laundry-demo-reports');
    expect((await reportingAdapter.machine('hs-2')).reportCount).toBe(0);
  });
});

describe('moderation', () => {
  async function signedIn() {
    sessionStorage.setItem('laundry-staff-session:https://api.example.test', JSON.stringify({ idToken: 'tok', expiresAt: Date.now() + 3600e3, email: 'staff@g.ucla.edu' }));
    const { S } = await import('../src/store');
    S.machines = machines.map(m => ({ ...S.machines[0], ...m, code: m.id, num: Number(m.id.slice(3)), live: true })); S.source = 'live';
    S.liveRooms = [{ id: 'hedrick-summit', name: 'Hedrick Summit', slug: 'hedrick-summit', live: true }];
    return { S, L: await import('../src/admin/staffActions') };
  }
  it('removes real reports through the API and demo ones in this browser; the inbox shows them as Removed', async () => {
    const { S, L } = await signedIn();
    const real = { id: 'real-1', machineCode: 'hs-1', roomId: 'hedrick-summit', outcome: 'problem', symptoms: ['no_heat'], setting: null, createdAt: new Date().toISOString(), undoneAt: null, resolvedBy: null, adminStatus: 'new' };
    let removed = false;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/admin/reports/bulk')) { removed = true; return json({ updated: JSON.parse(String(init!.body)).ids.length, failed: 0, results: [] }); }
      if (url.includes('/admin/reports')) return json({ reports: [removed ? { ...real, adminStatus: 'removed', undoneAt: new Date().toISOString(), resolvedBy: 'staff', removedReason: 'spam' } : real] });
      return json({ id: 'hedrick-summit', name: 'Hedrick Summit', machines: [] });
    });
    await L.loadInbox();
    expect(S.adminReports.length).toBeGreaterThan(100); // real + demo problems
    const demo = S.adminReports.find(r => r.id.startsWith('demo-') && r.status === 'New')!, mine = S.adminReports.find(r => r.id === 'real-1')!;
    const res = await L.removeReports([mine, demo], 'spam');
    expect(res.text).toBe('2 reports removed.');
    const body = JSON.parse(String(fetchMock.mock.calls.find(([u]) => String(u).endsWith('/admin/reports/bulk'))![1].body));
    expect(body).toEqual({ ids: ['real-1'], action: 'remove', reason: 'spam' });
    expect(S.adminReports.find(r => r.id === 'real-1')!.status).toBe('Removed');
    expect(S.adminReports.find(r => r.id === demo.id)!).toMatchObject({ status: 'Removed', removedReason: 'spam' });
    expect(L.feed.facts.find(f => f.id === demo.id)!.removed).toBe(true);
    await L.restoreReports([S.adminReports.find(r => r.id === demo.id)!]);
    expect(S.adminReports.find(r => r.id === demo.id)!.status).toBe('New');
  });
  it('Insights leaves removed reports out of every count', async () => {
    const { inRange } = await import('../src/lib/insights');
    const f = { id: 'x', machineId: 'hs-1', roomId: 'h', at: Date.now(), problem: true, labels: [], status: 'New' as const, byStudent: false };
    expect(inRange([f, { ...f, id: 'y', removed: true }], 7, 'all', Date.now()).map(x => x.id)).toEqual(['x']);
  });
});

describe('demo statuses', () => {
  it('give unknown machines a status from their last 3 days of demo reports, on /demo only, keeping real and staff statuses', async () => {
    const { S } = await import('../src/store'); const { applyDemoStatus } = await import('../src/lib/live');
    S.machines = machines.map(m => ({ ...S.machines[0], ...m, code: m.id, num: Number(m.id.slice(3)), live: true, status: 'unknown' as const, staffStatus: null }));
    S.machines[0].status = 'out'; S.machines[1].staffStatus = 'under_review'; S.machines[1].status = 'review';
    applyDemoStatus();
    const changed = S.machines.filter(m => m.demoStatus);
    expect(changed.length).toBeGreaterThan(20);
    expect(changed.every(m => ['working', 'caution', 'out'].includes(m.status) && /demo data/.test(m.backendReason || ''))).toBe(true);
    expect(S.machines[0]).toMatchObject({ status: 'out' }); expect(S.machines[0].demoStatus).toBeFalsy();
    expect(S.machines[1]).toMatchObject({ status: 'review' }); expect(S.machines[1].demoStatus).toBeFalsy();
    path = '/'; sessionStorage.removeItem('laundry-demo-reports');
    S.machines = S.machines.map(m => ({ ...m, status: 'unknown' as const, demoStatus: false }));
    applyDemoStatus(); expect(S.machines.some(m => m.demoStatus)).toBe(false);
  });
});

describe('archive window and the 1,000 demo reports', () => {
  it('Insights counts exactly 1,000 demo reports over 30 days (local days, none archived)', async () => {
    const { demoReports } = await import('../src/lib/demo-reports'); const { inRange } = await import('../src/lib/insights');
    const now = Date.parse('2026-12-03T23:30:00Z'); // evening in California: UTC is already the next day
    const facts = demoReports(machines, now).map(x => ({ id: x.id, machineId: x.machineCode, roomId: x.roomId, at: Date.parse(x.createdAt), problem: x.outcome === 'problem', labels: [], status: 'New' as const, byStudent: false }));
    expect(inRange(facts, 30, 'all', now)).toHaveLength(1000);
  });
  it('a shorter archive window squeezes all 1,000 into it, so the demo always has 1,000', async () => {
    const { settings } = await import('../src/lib/settings'); const { demoReports } = await import('../src/lib/demo-reports');
    settings.archiveDays = 7; const now = Date.now();
    const a = demoReports(machines, now);
    expect(a).toHaveLength(1000); expect(a.every(x => now - Date.parse(x.createdAt) < 7 * 864e5)).toBe(true);
    settings.archiveDays = 30;
  });
  it('machine pages leave out reports older than the archive window', async () => {
    const { settings } = await import('../src/lib/settings'); settings.archiveDays = 10;
    path = '/'; sessionStorage.removeItem('laundry-demo-reports');
    const day = 864e5, at = (d: number) => new Date(Date.now() - d * day).toISOString();
    fetchMock.mockImplementation(() => json({ machine: { code: 'hs-2', roomId: 'hedrick-summit', label: 'Washer 2', type: 'washer', status: 'works', reason: '', lastReportAt: null },
      recentReports: [{ id: 'new', machineCode: 'hs-2', outcome: 'worked_fine', setting: 'cold', createdAt: at(2) }, { id: 'old', machineCode: 'hs-2', outcome: 'worked_fine', setting: 'hot', createdAt: at(20) }] }));
    const { reportingAdapter } = await import('../src/lib/reporting-adapter');
    const d = await reportingAdapter.machine('hs-2');
    expect(d.recentReports.map(r => r.id)).toEqual(['new']); expect(d.settings).toEqual([{ setting: 'cold', worked: 1, loads: 1, extraMin: null }]);
  });
  it('the inbox marks old reports archived, fetches past the window, and saving the setting reloads', async () => {
    sessionStorage.setItem('laundry-staff-session:https://api.example.test', JSON.stringify({ idToken: 'tok', expiresAt: Date.now() + 3600e3, email: 'staff@g.ucla.edu' }));
    path = '/admin'; sessionStorage.removeItem('laundry-demo-reports');
    const at = (d: number) => new Date(Date.now() - d * 864e5).toISOString();
    const rep = (id: string, d: number) => ({ id, machineCode: 'hs-1', roomId: 'hedrick-summit', outcome: 'problem', symptoms: ['no_heat'], setting: null, createdAt: at(d), undoneAt: null, resolvedBy: null, adminStatus: 'new' });
    let saved = 30;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/admin/settings')) { saved = JSON.parse(String(init!.body)).archiveDays; return json({ archiveDays: saved }); }
      if (url.endsWith('/settings')) return json({ archiveDays: saved });
      if (url.includes('/admin/reports')) return json({ reports: [rep('fresh', 3), rep('old', 20)] });
      if (url.endsWith('/rooms')) return json({ rooms: [] });
      return json({});
    });
    const { S } = await import('../src/store'); const L = await import('../src/admin/staffActions');
    await L.loadInbox();
    expect(String(fetchMock.mock.calls.find(([u]) => String(u).includes('/admin/reports'))![0])).toContain('days=90');
    expect(S.adminReports.map(r => [r.id, r.archived])).toEqual([['fresh', false], ['old', false]]);
    expect(await L.saveArchiveDays(14)).toBeNull();
    expect(JSON.parse(String(fetchMock.mock.calls.find(([u]) => String(u).endsWith('/admin/settings'))![1].body))).toEqual({ archiveDays: 14 });
    expect(S.adminReports.find(r => r.id === 'old')!.archived).toBe(true);
    expect(L.feed.facts.find(f => f.id === 'old')!.archived).toBe(true);
  });
});

describe('the room Demo switch', () => {
  it('turns demo reports on, and Hedrick machines tell the same story as their sample colors', async () => {
    path = '/'; sessionStorage.removeItem('laundry-demo-reports');
    const { S } = await import('../src/store'); const { demoReportsOn, demoReports } = await import('../src/lib/demo-reports'); const { applyDemoStatus } = await import('../src/lib/live');
    const { HED } = await import('../src/data/sample');
    expect(demoReportsOn()).toBe(false);
    S.demoNotice = true; expect(demoReportsOn()).toBe(true);
    const hs = Array.from({ length: 44 }, (_, i) => ({ ...S.machines[0], id: `hs-${i + 1}`, code: `hs-${i + 1}`, num: i + 1, room: 'hedrick-summit', kind: (i % 2 ? 'washer' : 'dryer') as 'washer' | 'dryer', live: true, status: 'unknown' as const, staffStatus: null }));
    S.machines = hs; applyDemoStatus();
    const outNum = Number(Object.entries(HED).find(([, s]) => s === 'out')![0]), freeNum = Number(Object.entries(HED).find(([, s]) => s === 'free')![0]);
    expect(S.machines.find(m => m.num === outNum)!.status).toBe('out');
    expect(S.machines.find(m => m.num === freeNum)!.status).toBe('working');
    const recent = (n: number) => demoReports(S.machines).filter(x => x.machineCode === `hs-${n}` && Date.now() - Date.parse(x.createdAt) < 72 * 36e5 && !x.undoneAt);
    expect(recent(outNum).filter(x => x.outcome === 'problem').length).toBeGreaterThanOrEqual(2);
    expect(recent(freeNum).every(x => x.outcome === 'worked_fine')).toBe(true);
    expect(demoReports(S.machines)).toHaveLength(1000);
    S.demoNotice = false;
  });
});
