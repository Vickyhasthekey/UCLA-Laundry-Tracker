// The clothes-tips form: answers become API tags within the limits, washer and dryer ask
// different things, and the sample-data rules follow the care label.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_TAG, MAX_TAGS, emptyForm, summary, tagsFor, toRequest, type LoadForm } from '../src/lib/loadform';

const form = (p: Partial<LoadForm>): LoadForm => ({ ...emptyForm(), ...p });

describe('load form → clothes-tips request', () => {
  it('turns follow-up answers into specific tags', () => {
    expect(tagsFor(form({ clothes: ['Jeans', 'Sweaters', 'Delicates'], sweater: 'Wool or cashmere', delicate: 'Hand wash', color: 'Darks', bleed: true, size: 'Full', care: ['Do not tumble dry'] }), 'washer'))
      .toEqual(['Label: do not tumble dry', 'Jeans', 'Sweaters (wool or cashmere)', 'Delicates (hand wash)', 'Colors: darks', 'New clothes that may bleed dye', 'Load: full']);
    expect(tagsFor(form({ clothes: ['Sweaters'], sweater: 'Not sure' }), 'washer')).toEqual(['Sweaters']);
  });
  it('drops answers that do not apply to a dryer', () => {
    expect(tagsFor(form({ clothes: ['Towels'], color: 'Darks', bleed: true, care: ['Dry clean only', 'Lay flat to dry'], size: 'Small' }), 'dryer'))
      .toEqual(['Label: lay flat to dry', 'Towels', 'Load: small']);
  });
  it('keeps follow-ups only for picked clothes', () => {
    expect(tagsFor(form({ clothes: ['Jeans'], sweater: 'Wool or cashmere' }), 'washer')).toEqual(['Jeans']);
  });
  it('never sends more than 8 tags of 40 characters; the rest goes into the text', () => {
    const f = form({ clothes: ['Jeans', 'T-shirts', 'Hoodies', 'Gym clothes', 'Towels', 'Sheets', 'Sweaters', 'Delicates', 'Underwear & socks'], color: 'Mixed', size: 'Full', care: ['Hand wash only'], text: '  red sock  ' });
    const r = toRequest(f, 'washer');
    expect(r.chips).toHaveLength(MAX_TAGS);
    expect(r.chips.every(c => c.length <= MAX_TAG)).toBe(true);
    expect(r.chips[0]).toBe('Label: hand wash only');
    expect(r.text).toBe('red sock Also: Delicates, Underwear & socks, Colors: mixed, Load: full.');
    expect(r.text.length).toBeLessThanOrEqual(300);
  });
  it('summarises the last load', () => {
    expect(summary(form({ clothes: ['Jeans'], color: 'Darks', size: 'Full' }))).toBe('Jeans · Darks · Full load');
  });
});

describe('sample-data rule tips', () => {
  beforeEach(() => { vi.resetModules(); vi.stubEnv('VITE_API_BASE_URL', ''); vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} }); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  const machine = async (kind: 'washer' | 'dryer') => { const { S } = await import('../src/store'); return S.machines.find(m => m.kind === kind)!; };
  it('skips the dryer when the label says not to tumble dry, or the load is only wool', async () => {
    const { ruleTips } = await import('../src/lib/tips'), d = await machine('dryer');
    expect(ruleTips(d, ['Label: do not tumble dry', 'Towels'], '', true)).toMatchObject({ airDry: true, set: { heat: 'none' } });
    expect(ruleTips(d, ['Sweaters (wool or cashmere)', 'Load: small'], '', true)).toMatchObject({ airDry: true });
    const mixed = ruleTips(d, ['Towels', 'Sweaters (wool or cashmere)'], '', true);
    expect(mixed.airDry).toBeFalsy(); expect(mixed.set.heat).toBe('low'); expect(mixed.hang).toMatch(/wool/i);
  });
  it('washes darks and new clothes cold, and keeps dry-clean-only out of the washer', async () => {
    const { ruleTips } = await import('../src/lib/tips'), w = await machine('washer');
    const r = ruleTips(w, ['Jeans', 'Colors: darks', 'New clothes that may bleed dye'], '', true);
    expect(r.set.heat).toBe('cold'); expect(r.steps[0]).toMatch(/new clothes/i);
    expect(ruleTips(w, ['Label: dry clean only', 'T-shirts'], '', true)).toMatchObject({ airDry: true });
    expect(ruleTips(w, ['Towels', 'Colors: lights & whites'], '', false).set.heat).toBe('warm');
  });
});

describe('the form', () => {
  beforeEach(() => { vi.resetModules(); vi.stubEnv('VITE_API_BASE_URL', ''); vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} }); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  it('asks washer and dryer questions, care label first on a dryer', async () => {
    const { S } = await import('../src/store'), { Helper } = await import('../src/student/Tips');
    const w = S.machines.find(m => m.kind === 'washer')!, d = S.machines.find(m => m.kind === 'dryer')!;
    const wh = renderToStaticMarkup(createElement(Helper, { id: w.id })), dh = renderToStaticMarkup(createElement(Helper, { id: d.id }));
    expect(wh).toContain('Colors'); expect(wh).toContain('New clothes'); expect(wh).toContain('Dry clean only');
    expect(wh.indexOf('Load size')).toBeLessThan(wh.indexOf('Care label says'));
    expect(dh).not.toContain('>Colors<'); expect(dh).not.toContain('New clothes'); expect(dh).toContain('Lay flat to dry');
    expect(dh.indexOf('Care label says')).toBeLessThan(dh.indexOf('>Clothes<'));
    expect(wh).not.toContain('Same as last time'); expect(wh).toMatch(/disabled[^>]*>.*Get tips</);
  });
  it('offers the last answers when nothing is picked yet', async () => {
    const { S } = await import('../src/store'), { Helper } = await import('../src/student/Tips');
    S.lastLoadForm = { ...emptyForm(), clothes: ['Jeans'], color: 'Darks', size: 'Full' };
    const html = renderToStaticMarkup(createElement(Helper, { id: S.machines.find(m => m.kind === 'washer')!.id }));
    expect(html).toContain('Same as last time'); expect(html).toContain('Jeans · Darks · Full load');
  });
});

describe('AI result source line', () => {
  beforeEach(() => { vi.resetModules(); vi.stubEnv('VITE_API_BASE_URL', ''); vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} }); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  const res = { ai: true, set: { heat: 'cold' as const, extra: 0 }, why: 'Cold suits this load.', faster: null, steps: [], hang: null };
  it('uses this machine’s student reports for the suggested setting, or says there are none', async () => {
    const { S } = await import('../src/store'), { SuggestionDetails } = await import('../src/student/Tips');
    const w = S.machines.find(m => m.kind === 'washer')!;
    const withData = { ...w, live: true, rows: w.rows.map(r => r.heat === 'cold' ? { ...r, n: 4, d: 5 } : r) };
    const html = renderToStaticMarkup(createElement(SuggestionDetails, { m: withData, res }));
    expect(html).toContain('worked fine 4 times here'); expect(html).not.toMatch(/\d+ of \d+ times/); expect(html).not.toContain('no machine-specific');
    const none = { ...w, live: true, rows: w.rows.map(r => ({ ...r, n: 0, d: 0 })) };
    const quiet = renderToStaticMarkup(createElement(SuggestionDetails, { m: none, res }));
    expect(quiet).not.toContain('hand-note'); expect(quiet).toContain('AI suggestion · Follow the care label first');
  });
});

describe('start the timer from the AI result', () => {
  beforeEach(() => { vi.resetModules(); vi.stubEnv('VITE_API_BASE_URL', ''); vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} }); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  it('starts with the suggested setting and remembers the cycle time for next time', async () => {
    const { S } = await import('../src/store'), A = await import('../src/lib/actions'), { SuggestionDetails } = await import('../src/student/Tips');
    const base = S.machines.find(m => m.kind === 'dryer')!;
    const m = { ...base, id: 'hs-13', live: true, status: 'unknown' as const, mine: null, endsAt: null };
    S.machines = [...S.machines.filter(x => x.id !== m.id), m]; S.loads = [];
    const res = { ai: true, set: { heat: 'low' as const, extra: 9 }, why: 'Low heat for towels.', faster: null, steps: [], hang: null };
    expect(renderToStaticMarkup(createElement(SuggestionDetails, { m, res }))).toContain('Start 39-min timer · Low · +9 min');
    await A.startLoad(m, res.set, 42);
    expect(S.loads[0]).toMatchObject({ machineId: 'hs-13', setting: { heat: 'low', extra: 9 } });
    expect(Math.round((S.loads[0].endsAt - S.loads[0].startedAt) / 60e3)).toBe(51);
    expect(S.durations?.['hs-13']).toBe(42);
    S.loads = []; const fresh = { ...m, mine: null };
    expect(renderToStaticMarkup(createElement(SuggestionDetails, { m: fresh, res }))).toContain('Start 51-min timer');
  });
});

describe('live AI requests', () => {
  const fetchMock = vi.fn();
  beforeEach(() => { vi.resetModules(); vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test'); vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} }); vi.stubGlobal('fetch', fetchMock); fetchMock.mockReset(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  const reply = (extra = {}) => new Response(JSON.stringify({ setting: 'cold', extraMin: null, worked: 2, loads: 2, why: 'Cold suits jeans.', beforeYouStart: [], hangToDry: null, airDry: false, remainingToday: 8, cached: false, ...extra }));
  const live = async () => { const { S } = await import('../src/store'); const w = S.machines.find(m => m.kind === 'washer')!; return { S, m: { ...w, id: 'hs-6', live: true, status: 'unknown' as const, mine: null } }; };
  it('asks once when the same question is asked twice at the same time', async () => {
    const { m } = await live(); const { tips } = await import('../src/lib/tips');
    fetchMock.mockImplementation(() => Promise.resolve(reply()));
    const [a, b] = await Promise.all([tips(m, ['Jeans'], '', true), tips(m, ['Jeans'], '', true)]);
    expect(fetchMock).toHaveBeenCalledTimes(1); expect(a.why).toBe(b.why); expect(a.left).toBe(8);
    await tips(m, ['Jeans'], '', true); expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('shows tips left today on the form and on the answer, and says when an answer was reused', async () => {
    const { S, m } = await live(); const A = await import('../src/lib/actions'), { Helper, SuggestionDetails } = await import('../src/student/Tips');
    S.machines = [...S.machines.filter(x => x.id !== m.id), m];
    A.rememberAiLeft(8);
    expect(renderToStaticMarkup(createElement(Helper, { id: m.id }))).toContain('8 tips left today');
    S.aiLeft = { n: 3, day: 'Mon Jan 01 2001' };
    expect(renderToStaticMarkup(createElement(Helper, { id: m.id }))).not.toContain('left today');
    const res = { ai: true, set: { heat: 'cold' as const, extra: 0 }, why: 'x', faster: null, steps: [], hang: null };
    expect(renderToStaticMarkup(createElement(SuggestionDetails, { m, res: { ...res, left: 1 } }))).toContain('1 tip left today');
    expect(renderToStaticMarkup(createElement(SuggestionDetails, { m, res: { ...res, cached: true, left: 1 } }))).toContain('Repeat answer, no tip used');
  });
  it('pre-fills the timer with the cycle time staff set, until the student uses their own', async () => {
    const { S, m } = await live(); const { SuggestionDetails } = await import('../src/student/Tips');
    const res = { ai: true, set: { heat: 'cold' as const, extra: 0 }, why: 'x', faster: null, steps: [], hang: null };
    expect(renderToStaticMarkup(createElement(SuggestionDetails, { m: { ...m, cycleMin: 31 }, res }))).toContain('Start 31-min timer');
    S.durations = { 'hs-6': 40 };
    expect(renderToStaticMarkup(createElement(SuggestionDetails, { m: { ...m, cycleMin: 31 }, res }))).toContain('Start 40-min timer');
  });
});
