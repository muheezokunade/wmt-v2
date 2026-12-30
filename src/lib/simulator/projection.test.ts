import { describe, expect, it } from 'vitest';
import { addDays } from './core';
import { projectLine, reachDate, sameThing, totalOf, type Counted, type SimLine } from './projection';

const asOf = '2026-12-31';
const act = (amount: number, more: Partial<SimLine['counts'][number]> = {}): Counted & { starts?: string } => ({ series: 's', title: 'Read', amount, schedule: { kind: 'daily' }, ...more });
const line = (more: Partial<SimLine> = {}): SimLine => ({
  key: 'goal:g1', goal: { id: 'g1', title: 'Read', pillar: 'learning' }, activity: 'general', unit: 'pages',
  recorded: { amount: 0, from: '2026-01-01' }, counts: [act(1)], ownRate: null, ...more,
});
const at = (rate: number) => ({ kind: 'rate', rate }) as const;
const own = { kind: 'own', otherwise: 0.8 } as const;
const after = (n: number) => addDays(asOf, n);

describe('GOAL-SIM 2: the engine’s output', () => {
  it.each([
    ['one page daily for 700 days', 1, 700, 1, 700],
    ['one page daily for 700 days at 80%', 1, 700, 0.8, 560],
    ['half a page daily for 700 days', 0.5, 700, 1, 350],
    ['three pages daily for 365 days at 80%', 3, 365, 0.8, 876],
    ['₦1,000 daily for 365 days at 80%', 1000, 365, 0.8, 292_000],
  ])('%s', (_what, amount, days, rate, expected) => {
    expect(projectLine(line({ counts: [act(amount)] }), at(rate), asOf, after(days)).projected).toBeCloseTo(expected, 6);
  });

  it('thirty minutes four times a week for exactly 52 weeks is 104 hours', () => {
    const p = projectLine(line({ unit: 'minutes', counts: [act(30, { schedule: { kind: 'perWeek', times: 4 } })] }), at(1), asOf, after(364));
    expect(p.projected / 60).toBeCloseTo(104, 6);
    expect(p.perWeek).toBeCloseTo(120, 9);
  });

  it('what’s recorded is counted once: the days ahead begin tomorrow', () => {
    const p = projectLine(line({ recorded: { amount: 40, from: '2026-01-01' } }), at(1), asOf, after(1));
    expect(p.projected).toBe(1);
    expect(totalOf(p)).toBe(41);
    expect(projectLine(line(), at(1), asOf, asOf)).toMatchObject({ projected: 0, ifAll: 0 });
    expect(projectLine(line(), at(1), asOf, '2026-01-01').projected).toBe(0);
  });

  it('says whose pace it is: their own, or the plan kept at a rate', () => {
    expect(projectLine(line({ ownRate: 0.6 }), own, asOf, after(365))).toMatchObject({ basis: 'own', rate: 0.6, projected: expect.closeTo(219, 6), ifAll: 365 });
    expect(projectLine(line(), own, asOf, after(365))).toMatchObject({ basis: 'plan', rate: 0.8, projected: expect.closeTo(292, 6) });
    expect(projectLine(line({ ownRate: 0.6 }), at(1), asOf, after(10))).toMatchObject({ basis: 'plan', rate: 1, projected: 10 });
  });

  it('nothing kept is nothing, with no error', () => {
    expect(projectLine(line(), at(0), asOf, after(365)).projected).toBe(0);
    expect(reachDate(line(), at(0), asOf, 10)).toBeNull();
  });

  it('booked pauses, one action’s own pause, and a later first day', () => {
    const off = [{ from: after(3), to: after(5) }];
    expect(projectLine(line({ off }), at(1), asOf, after(10)).projected).toBe(7);
    expect(projectLine(line({ counts: [act(1), act(1, { series: 't' })], offFor: { t: off } }), at(1), asOf, after(10)).projected).toBe(17);
    expect(projectLine(line({ counts: [act(1, { starts: after(4) })] }), at(1), asOf, after(10)).projected).toBe(7);
    expect(projectLine(line({ counts: [act(1, { starts: after(40) })] }), at(1), asOf, after(10)).projected).toBe(0);
  });

  it('the page tracker keeps its own pace whatever rate is chosen', () => {
    const tracker = line({ key: 'page-tracker', goal: null, activity: 'quran-reading', counts: [], ownPerDay: 2.5 });
    for (const how of [own, at(1), at(0.5)]) {
      expect(projectLine(tracker, how, asOf, after(100))).toMatchObject({ basis: 'own', rate: null, ifAll: null, projected: 250, perWeek: 17.5, counts: [] });
    }
  });

  it('stops at the most there is, and says so', () => {
    const p = projectLine(line({ activity: 'quran-memorising', most: 100 }), at(1), asOf, after(365));
    expect(p).toMatchObject({ projected: 100, ifAll: 100, capped: true });
    expect(reachDate(line({ most: 100 }), at(1), asOf, 101)).toBeNull();
    expect(reachDate(line({ most: 100 }), at(1), asOf, 100)).toBe(after(100));
  });

  it('the day a total is reached', () => {
    expect(reachDate(line(), at(1), asOf, 100)).toBe(after(100));
    expect(reachDate(line(), at(0.8), asOf, 100)).toBe(after(125));
    expect(reachDate(line({ recorded: { amount: 100, from: '2026-01-01' } }), at(1), asOf, 100)).toBe(asOf);
    expect(reachDate(line({ counts: [act(1), act(1, { series: 't' })] }), at(1), asOf, 100)).toBe(after(50));
    expect(reachDate(line(), at(1), asOf, 1e9)).toBeNull();
  });

  it('is plain data, and finds the same thing next month by its actions', () => {
    const a = projectLine(line(), at(1), asOf, after(10));
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    const february = { ...a, key: 'goal:g9', goal: { ...a.goal!, id: 'g9' } };
    expect(sameThing(a, february)).toBe(true);
    expect(sameThing(a, { ...february, counts: [{ ...a.counts[0]!, series: 'other' }] })).toBe(false);
    expect(sameThing(a, { ...february, unit: 'minutes' })).toBe(false);
    expect(sameThing(a, { ...a, goal: null })).toBe(false);
  });
});
