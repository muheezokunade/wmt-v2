import { describe, expect, it } from 'vitest';
import { addDays, paceFrom } from './core';
import { heldRate, ownRate, trackerPace, type ActionVersion } from './pace';

const today = '2027-03-31';
const back = (n: number) => addDays(today, -n);
const last = (n: number) => Array.from({ length: n }, (_, i) => back(n - i));
const v = (more: Partial<ActionVersion> = {}): ActionVersion => ({ series: 'a', amount: 2, schedule: { kind: 'daily' }, from: '2027-01-01', to: null, ...more });
const run = (more: Partial<Parameters<typeof ownRate>[0]> = {}) =>
  ownRate({ versions: [v()], days: last(60), counts: () => true, ticks: new Set(last(60).map((d) => `a ${d}`)), today, ...more });

describe('GOAL-SIM 2: a goal’s own pace', () => {
  it('is what they did of what was due, held to the twentieth below', () => {
    expect(run()).toBe(1);
    expect(run({ ticks: new Set(last(30).slice(0, 25).map((d) => `a ${d}`)) })).toBe(0.8); // 25 of 30 is 0.83
    expect([0.79, 0.8, 0.999, 0.01, 0, 1.4].map(heldRate)).toEqual([0.75, 0.8, 0.95, 0.05, 0, 1]);
  });

  it('needs 14 days since they began, and four times due', () => {
    expect(run({ versions: [v({ from: back(13) })] })).toBeNull();
    expect(run({ versions: [v({ from: back(14) })] })).toBe(1);
    // Once a week: 30 days hold four or five of a weekday; a month in, three.
    const weekly = { kind: 'days', days: [1] } as const;
    expect(run({ versions: [v({ schedule: weekly })] })).toBe(1);
    expect(run({ versions: [v({ schedule: weekly, from: back(20) })] })).toBeNull();
  });

  it('nothing done is no pace: never a nought', () => {
    expect(run({ ticks: new Set() })).toBeNull();
  });

  it('a day that didn’t count is neither due nor missed', () => {
    const ticked = last(30).slice(0, 20);
    const ticks = new Set(ticked.map((d) => `a ${d}`));
    expect(run({ ticks })).toBe(0.65);
    // The other ten weren't days that count at all…
    expect(run({ ticks, days: [...last(60).slice(0, 30), ...ticked] })).toBe(1);
    // …or this action was set aside on them. The answer is the same, and says nothing about which.
    expect(run({ ticks, counts: (_s, d) => ticks.has(`a ${d}`) })).toBe(1);
  });

  it('today is left out: it isn’t over', () => {
    expect(run({ days: [...last(60), today] })).toBe(1);
  });

  it('counts each action by its amount, and by the version that ran that day', () => {
    const ticks = new Set(last(30).map((d) => `a ${d}`)); // the 3-page action kept, the 1-page one not
    expect(run({ versions: [v({ amount: 3 }), v({ series: 'b', amount: 1 })], ticks })).toBe(0.75);
    // It ran daily until 11 days ago, then only on days it never fell: those days aren't due.
    expect(run({ versions: [v({ to: back(11) }), v({ from: back(10), schedule: { kind: 'days', days: [] } })], ticks: new Set(last(30).slice(0, 20).map((d) => `a ${d}`)) })).toBe(1);
    // Two versions on the same day count once.
    expect(run({ versions: [v(), v({ from: back(5) })] })).toBe(1);
  });

  it('looks at the last 30 days, so an old bad spell isn’t held against them', () => {
    expect(run({ ticks: new Set(last(30).map((d) => `a ${d}`)) })).toBe(1);
  });
});

describe('GOAL-SIM 2: the page tracker’s pace', () => {
  const read = (days: string[], pages = 4) => days.map((day) => ({ day, pages }));
  const none = () => false;

  it('with every day counting it’s the pace part 1 has', () => {
    for (const n of [14, 20, 45, 100]) for (const every of [1, 2, 5]) {
      const rows = read(last(n).filter((_d, i) => i % every === 0));
      const first = rows[0]!.day;
      expect(trackerPace(rows, first, today, none)).toBeCloseTo(paceFrom(rows.map((r) => ({ day: r.day, amount: r.pages })), today)!.perDay, 9);
    }
    expect(trackerPace(read(last(13)), back(13), today, none)).toBeNull();
    expect(trackerPace([], back(60), today, none)).toBeNull();
  });

  it('a stretch of days that didn’t count doesn’t slow it, however long', () => {
    for (const away of [5, 10, 15, 25, 40]) {
      const rows = read(last(90).filter((d) => d < back(away)));
      expect(trackerPace(rows, back(90), today, (d) => d >= back(away))).toBe(4);
    }
    // The same empty days, counted, do.
    expect(trackerPace(read(last(90).filter((d) => d < back(10))), back(90), today, none)).toBeCloseTo((20 * 4) / 30, 9);
  });

  it('pages read on such a day are still theirs', () => {
    const rows = [...read(last(30).slice(0, 20)), { day: back(3), pages: 12 }];
    expect(trackerPace(rows, back(60), today, (d) => d >= back(10))).toBeGreaterThan(4 * 20 / 21);
  });
});
