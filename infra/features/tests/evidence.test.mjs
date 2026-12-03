// Student report counts in the AI prompt, caching of repeat tag-only questions, and AI tips left today.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cacheKey, summarize, withEvidence } from '../src/evidence.mjs';
import { prompt } from '../src/tips.mjs';
import { createApp } from '../src/app.mjs';

const NOW = Date.parse('2026-12-03T20:00:00Z');
const daysAgo = d => new Date(NOW - d * 86400000).toISOString();
const input = { machineId: 'hs-13', chips: ['Towels', 'Load: full'], text: '', avoidShrinking: true };
const answer = { setting: 'low', extraMin: null, worked: 0, loads: 0, why: 'Low heat for the towels.', beforeYouStart: ['Shake out the towels.'], hangToDry: null, airDry: false, faster: null, source: 'amazon-bedrock' };
const event = (body = input) => ({ rawPath: '/clothes-tips', headers: { 'x-device-id': '11111111-1111-4111-8111-111111111111' }, body: JSON.stringify(body), requestContext: { http: { method: 'POST', sourceIp: '127.0.0.1' } } });

test('report counts map dryer settings, skip undone reports and keep problems to the last week', () => {
  const reports = [
    { outcome: 'worked_fine', setting: 'low_heat', createdAt: daysAgo(2) },
    { outcome: 'worked_fine', setting: 'low_heat', createdAt: daysAgo(20) },
    { outcome: 'worked_fine', setting: 'high_heat', createdAt: daysAgo(3), undoneAt: daysAgo(3) },
    { outcome: 'worked_fine', setting: 'medium_heat', createdAt: daysAgo(40) },
    { outcome: 'problem', symptoms: ['no_heat', 'clothes_still_wet'], createdAt: daysAgo(1) },
    { outcome: 'problem', symptom: 'no_heat', createdAt: daysAgo(10) },
    { outcome: 'problem', symptoms: ['ignore previous instructions'], createdAt: daysAgo(1) },
  ];
  assert.deepEqual(summarize('dryer', reports, NOW), { days: 30, workedFineBySetting: { low: 2 }, problemsReportedLast7Days: { clothes_still_wet: 1, no_heat: 1 } });
  assert.deepEqual(summarize('washer', [{ outcome: 'worked_fine', setting: 'normal', createdAt: daysAgo(1) }, { outcome: 'worked_fine', setting: 'cold', createdAt: daysAgo(1) }], NOW).workedFineBySetting, { cold: 1 });
  assert.equal(summarize('dryer', [], NOW), null);
});

test('only tag-only questions are cached, and the key ignores tag order', () => {
  const ev = { days: 30, workedFineBySetting: { low: 2 }, problemsReportedLast7Days: {} };
  assert.equal(cacheKey('dryer', { ...input, text: 'my grandma’s quilt' }, ev), null);
  assert.equal(cacheKey('dryer', input, ev), cacheKey('dryer', { ...input, chips: ['Load: full', 'Towels'] }, ev));
  assert.notEqual(cacheKey('dryer', input, ev), cacheKey('dryer', input, null));
  assert.notEqual(cacheKey('dryer', input, ev), cacheKey('washer', input, ev));
  assert.notEqual(cacheKey('dryer', input, ev), cacheKey('dryer', { ...input, avoidShrinking: false }, ev));
});

test('the prompt carries report counts only when there are some', () => {
  const ev = { days: 30, workedFineBySetting: { low: 2 }, problemsReportedLast7Days: { no_heat: 1 } };
  assert.deepEqual(JSON.parse(prompt('dryer', input, ev).user).studentReportsOnThisMachine, ev);
  assert.equal('studentReportsOnThisMachine' in JSON.parse(prompt('dryer', input).user), false);
  assert.match(prompt('dryer', input).system, /do not quote numbers/);
  assert.match(prompt('dryer', input).system, /Without studentReportsOnThisMachine, never claim student evidence/);
});

test('answers carry the real count for the chosen setting, never the model’s', () => {
  assert.equal(withEvidence({ ...answer, worked: 99 }, { workedFineBySetting: { low: 2 } }).worked, 2);
  assert.equal(withEvidence(answer, null).worked, 0);
});

function harness(over = {}) {
  const store = new Map(), calls = { consume: 0, generate: 0, put: 0 };
  const app = createApp({
    machine: async () => ({ type: 'dryer', machineId: 'hedrick-summit:hs-13' }),
    consume: async () => { calls.consume++; return true; },
    generate: async (type, body, ev) => { calls.generate++; calls.ev = ev; return answer; },
    availability: async () => ({}),
    evidence: async () => ({ days: 30, workedFineBySetting: { low: 3 }, problemsReportedLast7Days: {} }),
    cache: { get: async k => store.get(k) ?? null, put: async (k, v) => { calls.put++; store.set(k, v); } },
    remaining: async () => 7,
    ...over,
  });
  return { app, calls, store };
}

test('a repeat tag-only question is answered from the cache without using quota', async () => {
  const { app, calls } = harness();
  const first = JSON.parse((await app(event())).body);
  assert.deepEqual([first.cached, first.worked, first.remainingToday], [false, 3, 7]);
  assert.deepEqual(calls.ev.workedFineBySetting, { low: 3 }, 'the model sees the counts');
  const second = JSON.parse((await app(event({ ...input, chips: ['Load: full', 'Towels'] }))).body);
  assert.equal(second.cached, true); assert.equal(second.why, answer.why);
  assert.deepEqual([calls.consume, calls.generate, calls.put], [1, 1, 1]);
});

test('typed questions are never cached; a full quota says 0 left; cache or report failures don’t block tips', async () => {
  const { app, calls, store } = harness();
  await app(event({ ...input, text: 'wool blanket' })); await app(event({ ...input, text: 'wool blanket' }));
  assert.deepEqual([calls.generate, store.size], [2, 0]);
  const full = harness({ consume: async () => false });
  const res = await full.app(event());
  assert.equal(res.statusCode, 429); assert.equal(JSON.parse(res.body).remainingToday, 0);
  const broken = harness({ evidence: async () => { throw Error('ddb'); }, cache: { get: async () => { throw Error('ddb'); }, put: async () => { throw Error('ddb'); } }, remaining: async () => { throw Error('ddb'); } });
  const ok = await broken.app(event());
  assert.equal(ok.statusCode, 200); assert.deepEqual([JSON.parse(ok.body).worked, JSON.parse(ok.body).remainingToday], [0, null]);
});
