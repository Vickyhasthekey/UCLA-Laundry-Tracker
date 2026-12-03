import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Machine } from '../src/types';

const fetchMock = vi.fn();
let saved: Map<string, string>;
beforeEach(() => {
  vi.resetModules(); vi.useFakeTimers(); vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test');
  saved = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) || null, setItem: (k: string, v: string) => saved.set(k, v) });
  vi.stubGlobal('fetch', fetchMock); fetchMock.mockReset();
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
async function setup() {
  const { S, UI } = await import('../src/store');
  const m: Machine = { ...S.machines[0], id: 'hs-16', code: 'hs-16', room: 'hedrick-summit', num: 16, kind: 'washer', live: true, status: 'unknown', mine: null, reports: [], spot: { x: 120, y: 128 } };
  S.source = 'live'; S.demoNotice = false; S.load = null; S.loads = []; S.machines = [m]; S.viewRoom = m.room; S.view = 'map';
  const { SAMPLE_PLAN } = await import('../src/lib/floorplan');
  S.liveRooms = [{ id: m.room, name: 'Hedrick Summit', slug: m.room, live: true, hasMap: true, plan: SAMPLE_PLAN }]; UI.live = { state: 'ok' };
  return { S, m };
}
it('restores the Demo button, persists its selection, and keeps Your load and refresh', async () => {
  const { S } = await setup(); const { RoomView } = await import('../src/student/RoomView');
  const render = () => renderToStaticMarkup(createElement(RoomView));
  expect(render()).toContain('>Demo</button>'); expect(render()).not.toContain('Demo inventory colors.');
  const { toggleDemoNotice } = await import('../src/lib/actions'); toggleDemoNotice();
  const html = render(); expect(html).toContain('Demo inventory colors.'); expect(html).toContain('Your load'); expect(html).toContain('Refresh room');
  expect(JSON.parse(saved.get('laundry-tracker-v5')!).demoNotice).toBe(true);
  toggleDemoNotice(); expect(S.demoNotice).toBe(false); expect(render()).not.toContain('Demo inventory colors.'); expect(fetchMock).not.toHaveBeenCalled();
});
it('restores original sample colors without changing server records or positions', async () => {
  const { S, m } = await setup(); S.demoNotice = true;
  const { inventoryView } = await import('../src/lib/demo-inventory');
  for (const [num, status] of [[16, 'free'], [3, 'inuse'], [7, 'out'], [15, 'caution'], [18, 'review'], [28, 'unconfirmed']] as const) expect(inventoryView({ ...m, num }).status).toBe(status);
  const preview = inventoryView(m); expect(preview).toMatchObject({ id: m.id, live: true, spot: m.spot, demoInventory: true });
  expect(m.status).toBe('unknown'); expect(inventoryView({ ...m, room: 'other' }).status).toBe('unknown');
  S.demoNotice = false; expect(inventoryView(m)).toBe(m);
});
it('restores the latest shared condition after a refresh while demo colors are on', async () => {
  const { S, m } = await setup(); S.demoNotice = true;
  fetchMock.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ machine: { code: m.id, roomId: m.room, label: 'Washer 16', type: 'washer', status: 'broken', reason: 'Leaking', lastReportAt: null }, recentReports: [] }))));
  const { refreshMachine } = await import('../src/lib/live'); await refreshMachine(m.id);
  const { inventoryView } = await import('../src/lib/demo-inventory'); expect(inventoryView(m).status).toBe('free'); expect(m.status).toBe('out');
  const { MachinePage } = await import('../src/student/MachinePage'); const html = renderToStaticMarkup(createElement(MachinePage, { id: m.id }));
  // The page shows the real shared status (no demo-inventory notes); the sticker keeps the demo colors.
  expect(html).not.toContain('Demo inventory.'); expect(html).not.toContain('Sample colors only'); expect(html).toContain('Problem reported.'); expect(html).toContain('Clothes tips (AI)');
  expect(html).toContain('id="timer-duration"'); expect(html).toContain('Students reported this machine out of order.'); // timers allowed with a warning
  S.demoNotice = false; expect(inventoryView(m).status).toBe('out');
});
it('uses the existing API machine ID for shared reports in demo mode', async () => {
  const { S, m } = await setup(); S.demoNotice = true;
  const report = { id: 'demo-toggle-check', machineCode: m.id, outcome: 'problem', symptoms: ['wont_drain'], createdAt: new Date().toISOString() };
  const machine = { code: m.id, roomId: m.room, label: 'Washer 16', type: 'washer', status: 'broken', reason: "Won't drain", lastReportAt: report.createdAt };
  fetchMock.mockImplementation((_url: string, options: { method: string }) => Promise.resolve(new Response(JSON.stringify(options.method === 'POST' ? { report, machine } : { machine, recentReports: [report] }))));
  const { live } = await import('../src/lib/live'); expect(await live.submit(m, 'problem', ['wont_drain'])).toBe(null);
  const post = fetchMock.mock.calls.find(([, options]) => options.method === 'POST')!;
  expect(post[0]).toBe('https://api.example.test/machines/hs-16/reports'); expect(m.reports[0].mine).toBe(true); expect(m.status).toBe('out');
});
it('keeps real AI and persistent personal timers connected in demo mode', async () => {
  const { S, m } = await setup(); S.demoNotice = true;
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ setting: 'cold', why: 'Cold water suits this load.', beforeYouStart: [], hangToDry: null, airDry: false })));
  const { tips } = await import('../src/lib/tips'); expect((await tips(m, ['Jeans'], '', true)).ai).toBe(true);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).machineId).toBe(m.id);
  const { startLoad } = await import('../src/lib/actions'); await startLoad(m, { heat: 'cold', extra: 0 }, 30);
  expect(S.loads[0].machineId).toBe(m.id); expect(m.status).toBe('unknown'); expect(JSON.parse(saved.get('laundry-tracker-v5')!).loads).toHaveLength(1);
});
