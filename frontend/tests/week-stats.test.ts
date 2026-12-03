// My loads "This week" tiles: computed from this browser's finished timers, never sample numbers in live mode.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { weekStart, weekStats } from '../src/lib/weekstats';
import type { Load, LoadHistoryItem } from '../src/types';

const M = 60e3, H = 60 * M, D = 24 * H;
// Thursday 3 Dec 2026, 12:00 local; the week starts Monday 30 Nov 00:00 local.
const NOW = new Date(2026, 11, 3, 12).getTime();
const MONDAY = new Date(2026, 10, 30).getTime();

const hist = (o: Partial<LoadHistoryItem> & { endedAt: number; min: number }): LoadHistoryItem => ({
  kind: 'dryer', machineId: 'd1', minutes: o.min, at: o.endedAt + M, startedAt: o.endedAt - o.min * M, live: true, ...o,
});
const load = (o: Partial<Load>): Load => ({
  id: 'L' + Math.random(), machineId: 'w1', kind: 'washer', setting: { heat: 'cold', extra: 0 }, startedAt: NOW - H, endsAt: NOW - 20 * M, done: true, ping: false, ...o,
});

describe('weekStart', () => {
  it('is Monday 00:00 local time', () => {
    expect(weekStart(NOW)).toBe(MONDAY);
    expect(weekStart(MONDAY)).toBe(MONDAY);
    expect(weekStart(MONDAY - 1)).toBe(new Date(2026, 10, 23).getTime()); // Sunday night belongs to last week
  });
});

describe('weekStats', () => {
  it('empty week: zero loads, nothing to rate, no average', () => {
    expect(weekStats([], [], NOW)).toEqual({ loads: 0, dryFirst: 0, dryRated: 0, avgMin: null });
  });

  it('mixed washer and dryer loads', () => {
    const h = [
      hist({ endedAt: NOW - 1 * D, min: 50, rating: 'dry' }),
      hist({ endedAt: NOW - 2 * D, min: 60, rating: 'damp' }),
      hist({ endedAt: NOW - 2 * D, min: 30, rating: 'worked', kind: 'washer', machineId: 'w1' }),
      hist({ endedAt: NOW - 3 * D, min: 40, rating: 'hot' }),
    ];
    expect(weekStats(h, [], NOW)).toEqual({ loads: 4, dryFirst: 1, dryRated: 3, avgMin: 45 });
  });

  it('unrated loads count as loads but not as dryness ratings', () => {
    const h = [
      hist({ endedAt: NOW - H, min: 50, rating: 'dry' }),
      hist({ endedAt: NOW - 2 * H, min: 50 }), // dismissed without a rating
      hist({ endedAt: NOW - 3 * H, min: 50, rating: 'problem' }), // "Something else went wrong"
    ];
    const done = [load({ kind: 'dryer', machineId: 'd2', startedAt: NOW - 70 * M, endsAt: NOW - 20 * M, doneAt: NOW - 20 * M, scope: 'api' })]; // waiting for a rating
    expect(weekStats(h, done, NOW)).toEqual({ loads: 4, dryFirst: 1, dryRated: 1, avgMin: 50 });
  });

  it('running and cancelled timers are not counted', () => {
    // A cancelled timer is removed from S.loads, so only a running one can be left here.
    const running = [load({ done: false, startedAt: NOW - 10 * M, endsAt: NOW + 20 * M })];
    expect(weekStats([], running, NOW)).toEqual({ loads: 0, dryFirst: 0, dryRated: 0, avgMin: null });
  });

  it('leaves out loads that finished last week', () => {
    const h = [
      hist({ endedAt: MONDAY - M, min: 90, rating: 'dry' }), // Sunday 23:59
      hist({ endedAt: NOW - 10 * D, min: 90, rating: 'dry' }),
      hist({ endedAt: MONDAY + M, min: 45, rating: 'damp' }),
      { kind: 'dryer', machineId: 'd1', rating: 'dry', minutes: 60, at: MONDAY - D } as LoadHistoryItem, // old entry shape
    ];
    expect(weekStats(h, [], NOW)).toEqual({ loads: 1, dryFirst: 0, dryRated: 1, avgMin: 45 });
  });

  it('counts added time in the average and not as dry on the first try', () => {
    const h = [
      hist({ endedAt: NOW - H, min: 60 + 9, rating: 'dry', addedMin: 9 }),
      hist({ endedAt: NOW - 2 * H, min: 60, rating: 'dry' }),
    ];
    expect(weekStats(h, [], NOW)).toEqual({ loads: 2, dryFirst: 1, dryRated: 2, avgMin: 65 }); // (69 + 60) / 2 = 64.5
  });

  it('live mode ignores entries that did not come from API machines (the seeded sample history)', () => {
    const sample: LoadHistoryItem[] = [{ kind: 'dryer', machineId: 'hs-33', rating: 'dry', minutes: 48, at: NOW - H }];
    expect(weekStats(sample, [], NOW, { liveOnly: true })).toEqual({ loads: 0, dryFirst: 0, dryRated: 0, avgMin: null });
    expect(weekStats(sample, [], NOW)).toEqual({ loads: 1, dryFirst: 1, dryRated: 1, avgMin: 48 });
  });
});

describe('My loads tiles with the real actions', () => {
  let saved: Map<string, string>;
  beforeEach(() => {
    vi.resetModules(); vi.useFakeTimers(); vi.setSystemTime(NOW);
    saved = new Map(); vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) || null, setItem: (k: string, v: string) => saved.set(k, v), removeItem: (k: string) => saved.delete(k) });
  });
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  const setup = async () => {
    const store = await import('../src/store');
    const A = await import('../src/lib/actions');
    const { MyLoads } = await import('../src/student/Loads');
    const render = () => renderToStaticMarkup(createElement(MyLoads));
    return { ...store, A, render };
  };
  const tiles = (html: string) => [...html.matchAll(/<div class="stat [a-z]+"><span>[^<]+<\/span>(<b[^>]*>.*?<\/b>)<\/div>/g)].map(x => x[1].replace(/<[^>]+>/g, ''));

  it('sample mode: numbers come from the sample history, not hardcoded', async () => {
    const { S, render } = await setup();
    S.history = [hist({ endedAt: NOW - H, min: 40, rating: 'damp', live: false })];
    expect(tiles(render())).toEqual(['1', '0/1', '40min']);
  });

  it('live mode: the seeded sample history is ignored, with dashes and a hint', async () => {
    const { S, render } = await setup();
    S.source = 'live';
    expect(S.history.length).toBeGreaterThan(0); // the seed still has sample entries
    const html = render();
    expect(tiles(html)).toEqual(['0', '–', '–']);
    expect(html).toContain('No finished timers since Monday');
  });

  it('start, add time, finish and rate a dryer; a cancelled timer never counts', async () => {
    const { S, A, render } = await setup();
    const dryer = S.machines.find(m => m.kind === 'dryer' && m.status === 'free')!;
    const washer = S.machines.find(m => m.kind === 'washer' && m.status === 'free')!;
    S.history = []; S.loads = [];

    await A.startLoad(washer, { heat: 'cold', extra: 0 });
    A.cancelLoad(S.loads[0]);
    expect(tiles(render())).toEqual(['0', '–', '–']);

    await A.startLoad(dryer, { heat: 'medium', extra: 0 });
    const L = S.loads[0];
    A.addTime(L, 9);
    const length = L.endsAt - L.startedAt;
    vi.setSystemTime(L.endsAt - (S.clock || 0)); // the timer runs out
    A.finishLoad(L);
    expect(tiles(render())[0]).toBe('1'); // finished, not rated yet
    A.rate(L, 'dry');
    expect(S.history[0]).toMatchObject({ rating: 'dry', addedMin: 9, kind: 'dryer' });
    expect(tiles(render())).toEqual(['1', '0/1', Math.round(length / M) + 'min']); // dry, but only after +9 min
  });
});

describe('demo skip-ahead', () => {
  it('Finish my loads keeps the planned length, so Avg cycle is the timer length, not 0', async () => {
    vi.resetModules(); vi.stubEnv('VITE_API_BASE_URL', '');
    const { S, now } = await import('../src/store'); const A = await import('../src/lib/actions'); const { weekStats } = await import('../src/lib/weekstats');
    S.loads = []; S.history = [];
    const m = S.machines.find(x => x.kind === 'dryer' && !x.mine)!;
    await A.startLoad(m, { heat: 'medium', extra: 0 });
    const planned = Math.round((S.loads[0].endsAt - S.loads[0].startedAt) / 60e3);
    A.finishAll();
    expect(weekStats(S.history, S.loads, now()).avgMin).toBe(planned);
    expect(planned).toBeGreaterThan(10);
  });
});
