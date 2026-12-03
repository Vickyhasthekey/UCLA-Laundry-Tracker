import { describe, expect, it } from 'vitest';
import { bucket, byHour, inRange, niceScale, perDay, previousProblems, topMachines, topProblems, type Fact } from '../src/lib/insights';
import { toFact } from '../src/admin/staffActions';

const NOW = new Date(2026, 11, 3, 15, 0).getTime(), H = 36e5;
const f = (id: string, hoursAgo: number, extra: Partial<Fact> = {}): Fact => ({ id, machineId: 'hs-1', roomId: 'hedrick-summit', at: NOW - hoursAgo * H, problem: true, labels: ['Won’t start'], status: 'New', byStudent: false, ...extra });

describe('insights', () => {
  const facts = [
    f('a', 1), f('b', 2, { machineId: 'hs-2', labels: ['No heat', 'Won’t start'] }), f('c', 30, { problem: false, labels: [] }),
    f('d', 24 * 8, { roomId: 'other' }), f('e', 3, { byStudent: true }), f('f', 24 * 20),
  ];
  it('keeps the calendar-day range, the room, and leaves out reports the student undid', () => {
    expect(inRange(facts, 7, 'all', NOW).map(x => x.id)).toEqual(['a', 'b', 'c']);
    expect(inRange(facts, 14, 'all', NOW).map(x => x.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(inRange(facts, 14, 'hedrick-summit', NOW).map(x => x.id)).toEqual(['a', 'b', 'c']);
  });
  it('compares with the range before only when the 30-day feed reaches it', () => {
    expect(previousProblems(facts, 7, 'all', NOW)).toBe(1);
    expect(previousProblems(facts, 30, 'all', NOW)).toBeNull();
  });
  it('counts per day, per problem, per machine and per hour', () => {
    const days = perDay(inRange(facts, 7, 'all', NOW), 7, NOW);
    expect(days).toHaveLength(7);
    expect(days[6]).toMatchObject({ problems: 2, worked: 0 });
    expect(days[5]).toMatchObject({ problems: 0, worked: 1 });
    expect(topProblems(inRange(facts, 7, 'all', NOW))).toEqual([{ label: 'Won’t start', value: 2 }, { label: 'No heat', value: 1 }]);
    expect(topMachines(inRange(facts, 7, 'all', NOW)).map(m => [m.machineId, m.value])).toEqual([['hs-1', 1], ['hs-2', 1]]);
    expect(byHour(inRange(facts, 7, 'all', NOW)).reduce((a, b) => a + b)).toBe(3);
  });
  it('groups machine status for the room table and picks clean axis steps', () => {
    expect(['free', 'inuse', 'working', 'caution', 'review', 'unconfirmed', 'out', 'unknown'].map(s => bucket({ status: s as never }))).toEqual(['working', 'working', 'working', 'look', 'look', 'look', 'out', 'none']);
    expect(niceScale(0)).toEqual({ top: 1, step: 1 });
    expect(niceScale(3)).toEqual({ top: 3, step: 1 });
    expect(niceScale(7)).toEqual({ top: 8, step: 2 });
    expect(niceScale(37)).toEqual({ top: 40, step: 10 });
  });
  it('turns API reports into facts with readable problem names', () => {
    expect(toFact({ id: 'x', machineCode: 'hs-29', roomId: 'hedrick-summit', outcome: 'problem', symptoms: ['wont_start', 'no_heat'], setting: null, createdAt: '2026-12-02T23:19:21.044Z', undoneAt: null, resolvedBy: 'student', adminStatus: 'needs_check' }))
      .toMatchObject({ machineId: 'hs-29', problem: true, labels: ['Won’t start', 'No heat'], status: 'Needs a check', byStudent: true });
  });
});

import { duration, timeToFix } from '../src/lib/insights';
describe('time to fix', () => {
  it('is the median over problem reports staff fixed', () => {
    const base = { machineId: 'hs-1', roomId: 'h', problem: true, labels: [], status: 'Fixed' as const, byStudent: false };
    const fx = (h: number) => ({ ...base, id: String(h), at: 0, fixedAt: h * 36e5 });
    expect(timeToFix([fx(1), fx(5), fx(30), { ...base, id: 'open', at: 0, fixedAt: null }])).toEqual({ median: 5 * 36e5, count: 3 });
    expect(timeToFix([fx(2), fx(4)])!.median).toBe(3 * 36e5);
    expect(timeToFix([{ ...base, id: 'x', at: 0 }])).toBeNull();
    expect([duration(20 * 6e4), duration(5 * 36e5), duration(52 * 36e5), duration(48 * 36e5)]).toEqual(['20 min', '5 h', '2 d 4 h', '2 d']);
  });
});
