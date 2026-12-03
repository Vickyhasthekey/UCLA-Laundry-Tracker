// "Your load" with live data: the card stays, the load survives a sync, and picks rank on the device
// from reported status (no /recommendations endpoint exists).
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoadPrefs, Machine } from '../src/types';

const fetchMock = vi.fn();
let saved: Map<string, string>;
beforeEach(() => {
  vi.resetModules(); vi.useFakeTimers(); vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test');
  saved = new Map(); vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) || null, setItem: (k: string, v: string) => saved.set(k, v), removeItem: (k: string) => saved.delete(k) });
  vi.stubGlobal('fetch', fetchMock); fetchMock.mockReset();
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const LOAD: LoadPrefs = { need: 'Wash', thick: 'Mixed', fabric: 'Cotton', full: 'Half', colors: 'Darks', avoid: false };

async function liveRoom(statuses: Machine['status'][]) {
  const { S, UI } = await import('../src/store');
  const base = S.machines[0];
  S.machines = statuses.map((status, i) => ({ ...base, id: `rw${i + 1}`, code: `rw${i + 1}`, num: i + 1, room: 'r-demo', kind: 'washer' as const, status, live: true, mine: null, endsAt: null, reports: [], rows: [], issue: status === 'caution' ? { text: 'Won’t drain', count: 1, since: 0 } : null }));
  S.loads = []; S.source = 'live'; S.liveRooms = [{ id: 'r-demo', name: 'Demo Hall', slug: 'r-demo', live: true }];
  S.viewRoom = 'r-demo'; S.view = 'grid'; S.kindTab = 'washer'; UI.live = { state: 'ok' };
  return { S };
}
const render = async () => { const { RoomView } = await import('../src/student/RoomView'); return renderToStaticMarkup(createElement(RoomView)); };

describe('Your load with live data', () => {
  it('shows the Your load card, not only the timer card', async () => {
    await liveRoom(['working']);
    const html = await render();
    expect(html).toContain('Your load'); expect(html).toContain('Tune');
    expect(html).not.toContain('Personal laundry timer'); // no timer running
  });

  it('ranks picks working first, then no reports, then caution, and leaves out out-of-order machines', async () => {
    const { S } = await liveRoom(['caution', 'out', 'unknown', 'working']);
    S.load = LOAD;
    const html = await render();
    expect(html).toContain('Best for your load');
    expect(html).not.toContain('Finding the best machines');
    const best = html.indexOf('Best washer'), also = html.indexOf('Also good');
    expect(best).toBeGreaterThan(-1); expect(also).toBeGreaterThan(best);
    expect(html.slice(best, also)).toContain('Washer 4'); expect(html.slice(best, also)).toContain('Reported working');
    expect(html.slice(also)).toContain('Washer 3'); expect(html.slice(also)).toContain('No recent reports');
    expect(html).not.toMatch(/of \d+ (loads worked|dry first try)/); // no made-up per-setting stats
    expect(fetchMock).not.toHaveBeenCalled(); // no /recommendations call
    expect(html).toContain('Washers 1, 2'); expect(html).not.toContain('Washers 1, 2, 3'); // caution + out, not "no recent reports"
  });

  it('shows the running timer card under Your load', async () => {
    const { S } = await liveRoom(['working']);
    const A = await import('../src/lib/actions');
    await A.startLoad(S.machines[0], { heat: 'cold', extra: 0 }, 30);
    const html = await render();
    expect(html).toContain('Your load'); expect(html).toContain('Personal laundry timer'); expect(html).toContain('View timer');
  });

  it('keeps the load after syncing with the API', async () => {
    const { S } = await liveRoom(['working']);
    S.load = LOAD;
    const machine = { code: 'rw1', roomId: 'r-demo', label: 'Washer 1', type: 'washer', status: 'works', reason: 'Reported working', lastReportAt: null };
    fetchMock.mockImplementation((url: string) => Promise.resolve(new Response(JSON.stringify(url.endsWith('/machines') ? { machines: [machine] } : { rooms: [{ roomId: 'r-demo', hall: 'Demo', name: 'Room' }] }))));
    const { syncLive } = await import('../src/lib/live'); await syncLive();
    expect(S.load).toEqual(LOAD);
  });
});
