// GOAL-SIM: the core's sums. The brief's section 20 first, then the Reviewer's (#830 c790) and the audit's own cases.
import { describe, expect, it } from 'vitest';
import { addMonths, finishDate, keepRate, opportunities, periodEnd, project, requiredFor, todayFor, type SimPlan } from './core';

const daily = { kind: 'daily' } as const;
const plan = (amount: number, count: number, more: Partial<SimPlan> = {}): SimPlan =>
  ({ amount, schedule: daily, start: '2027-01-01', period: { kind: 'days', count }, ...more });

describe('GOAL-SIM core: the brief, section 20', () => {
  it('one page a day for 700 days: 700 at 100%, 560 at 80%', () => {
    expect(project(plan(1, 700), 1).total).toBe(700);
    expect(project(plan(1, 700), 0.8).total).toBeCloseTo(560, 9);
  });

  it('half a page a day for 700 days at 100% is 350', () => {
    expect(project(plan(0.5, 700), 1).total).toBe(350);
  });

  it('three pages a day for 365 days at 80% is 876; ₦1,000 a day the same way is ₦292,000', () => {
    expect(project(plan(3, 365), 0.8).total).toBeCloseTo(876, 9);
    expect(project(plan(1000, 365), 0.8).total).toBeCloseTo(292_000, 6);
  });

  it('thirty minutes four times a week for exactly 52 weeks is 6,240 minutes (104 hours)', () => {
    const r = project({ amount: 30, schedule: { kind: 'perWeek', times: 4 }, start: '2027-01-04', period: { kind: 'calendar', unit: 'week', count: 52 } }, 1);
    expect(r.opportunities).toBe(208);
    expect(r.total / 60).toBe(104);
  });

  it('chosen weekdays are counted on the calendar', () => {
    // January 2027 starts on a Friday: 5 Fridays, 5 Saturdays, 5 Sundays, 4 of each other day.
    expect(opportunities({ kind: 'days', days: [1, 3] }, '2027-01-01', '2027-01-31')).toBe(8);
    expect(opportunities({ kind: 'days', days: [5, 6, 0] }, '2027-01-01', '2027-01-31')).toBe(15);
    expect(opportunities({ kind: 'weekdays' }, '2027-01-01', '2027-01-31')).toBe(21);
    expect(opportunities(daily, '2027-01-01', '2027-01-31')).toBe(31);
  });

  it('a calendar quarter is the rest of the quarter the start is in; three months is three months', () => {
    expect(periodEnd('2027-01-01', { kind: 'quarter' })).toBe('2027-03-31');
    expect(project(plan(1, 0, { period: { kind: 'quarter' } }), 1).days).toBe(90);
    expect(periodEnd('2027-01-01', { kind: 'calendar', unit: 'month', count: 3 })).toBe('2027-03-31');
    expect(periodEnd('2027-02-15', { kind: 'calendar', unit: 'month', count: 3 })).toBe('2027-05-14');
  });

  it('leap years: 2028 has 366 days, and 29 February is a day like any other', () => {
    expect(project(plan(1, 0, { start: '2028-01-01', period: { kind: 'calendar', unit: 'year', count: 1 } }), 1).days).toBe(366);
    expect(project(plan(1, 0, { start: '2027-01-01', period: { kind: 'calendar', unit: 'year', count: 1 } }), 1).days).toBe(365);
  });

  it('what is already done is counted once', () => {
    const r = project(plan(2, 10, { done: 100 }), 1);
    expect(r.added).toBe(20);
    expect(r.total).toBe(120);
    expect(r.totalIfAll).toBe(120);
  });

  it('paused days are left out, and overlapping pauses aren\'t taken twice', () => {
    const pauses = [{ from: '2027-01-05', to: '2027-01-11' }, { from: '2027-01-10', to: '2027-01-12' }];
    expect(project(plan(1, 31, { pauses }), 1).opportunities).toBe(31 - 8);
    // Mondays only: the 4th, 11th, 18th and 25th; the 11th is paused.
    expect(opportunities({ kind: 'days', days: [1] }, '2027-01-01', '2027-01-31', pauses)).toBe(3);
  });

  it('nothing kept gives nothing, without an error', () => {
    const r = project(plan(3, 365), 0);
    expect(r.added).toBe(0);
    expect(r.addedIfAll).toBe(1095);
    expect(finishDate(plan(3, 365), 0, 100)).toBeNull();
    expect(requiredFor(100, plan(0, 365), 0)).toBeNull();
  });

  it('working back rounds up, so the amount is always enough', () => {
    // 20 books of 250 pages in 2027, every day, at 80%: 5,000 ÷ (365 × 0.8) = 17.12…, so 18.
    const r = requiredFor(5000, { schedule: daily, start: '2027-01-01', period: { kind: 'calendar', unit: 'year', count: 1 } }, 0.8)!;
    expect(r.exact).toBeCloseTo(17.1233, 3);
    expect(r.rounded).toBe(18);
    // By halves, when a half can be kept.
    expect(requiredFor(5000, { schedule: daily, start: '2027-01-01', period: { kind: 'days', count: 365 } }, 0.8, 0.5)!.rounded).toBe(17.5);
    // Exactly enough is not one more.
    expect(requiredFor(730, { schedule: daily, start: '2027-01-01', period: { kind: 'days', count: 365 } }, 1)!.rounded).toBe(2);
    expect(requiredFor(10, { schedule: daily, start: '2027-01-01', period: { kind: 'days', count: 5 }, done: 12 }, 1)!.rounded).toBe(0);
  });
});

describe('GOAL-SIM core: the Reviewer\'s cases (#830 c790)', () => {
  it('29 February inside and outside a range', () => {
    expect(opportunities(daily, '2028-02-28', '2028-03-01')).toBe(3);
    expect(opportunities(daily, '2027-02-28', '2027-03-01')).toBe(2);
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(periodEnd('2028-02-29', { kind: 'calendar', unit: 'year', count: 1 })).toBe('2029-02-28');
  });

  it('a quarter that starts mid-month counts only what is left of it', () => {
    expect(periodEnd('2027-02-15', { kind: 'quarter' })).toBe('2027-03-31');
    expect(project(plan(1, 0, { start: '2027-02-15', period: { kind: 'quarter' } }), 1).days).toBe(14 + 31);
    expect(periodEnd('2027-12-30', { kind: 'quarter' })).toBe('2027-12-31');
  });

  it('a time zone behind Lagos starts on its own day', () => {
    const at = new Date('2026-12-31T06:00:00Z');
    expect(todayFor(at, 'Africa/Lagos')).toBe('2026-12-31');
    expect(todayFor(at, 'America/Los_Angeles')).toBe('2026-12-30');
    expect(todayFor(at, null)).toBe('2026-12-31');
  });

  it('0% kept', () => {
    expect(keepRate(0)).toBe(0);
    expect(keepRate(-0.2)).toBe(0);
    expect(keepRate(1.4)).toBe(1);
    expect(keepRate(Number.NaN)).toBe(0);
    expect(project(plan(1, 30), 0).total).toBe(0);
  });

  it('a day count of 1, and a very long one (ten years and beyond) stay exact and quick', () => {
    expect(project(plan(1, 1), 1)).toMatchObject({ days: 1, opportunities: 1, end: '2027-01-01' });
    const started = performance.now();
    const long = project({ amount: 1, schedule: { kind: 'days', days: [1, 3, 5] }, start: '2027-01-01', period: { kind: 'days', count: 36_525 } }, 1);
    expect(performance.now() - started).toBeLessThan(50);
    expect(long.days).toBe(36_525);
    expect(long.opportunities).toBe(15_654);
  });

  it('three times a week against the days they picked: the same over whole weeks, different over part of one', () => {
    const picked = { kind: 'days', days: [1, 3, 5] } as const;
    const any3 = { kind: 'perWeek', times: 3 } as const;
    expect(opportunities(picked, '2027-01-04', '2027-01-31')).toBe(12);
    expect(opportunities(any3, '2027-01-04', '2027-01-31')).toBe(12);
    // Mon 4 to Wed 6: Monday and Wednesday picked, against 3 sevenths of a week's three.
    expect(opportunities(picked, '2027-01-04', '2027-01-06')).toBe(2);
    expect(opportunities(any3, '2027-01-04', '2027-01-06')).toBeCloseTo(9 / 7, 9);
  });
});

describe('GOAL-SIM core: finish dates', () => {
  it('the day the target is expected, and the start when it\'s already reached', () => {
    expect(finishDate(plan(1, 0), 1, 31)).toBe('2027-01-31');
    expect(finishDate(plan(1, 0), 0.5, 31)).toBe('2027-03-03');   // 62 days
    expect(finishDate(plan(1, 0, { done: 40 }), 1, 31)).toBe('2027-01-01');
    expect(finishDate({ amount: 1, schedule: { kind: 'days', days: [1] }, start: '2027-01-01' }, 1, 2)).toBe('2027-01-11');
  });

  it('pauses push it later; past the limit it says it can\'t', () => {
    expect(finishDate(plan(1, 0, { pauses: [{ from: '2027-01-10', to: '2027-01-19' }] }), 1, 31)).toBe('2027-02-10');
    expect(finishDate(plan(1, 0), 1, 10_000)).toBeNull();
    expect(finishDate(plan(1, 0), 1, 10_000, 20_000)).toBe('2054-05-18');
  });
});

describe('GOAL-SIM core: bad input', () => {
  it('refuses a day that isn\'t one', () => {
    expect(() => project(plan(1, 1, { start: '2027-02-30' }), 1)).toThrow(RangeError);
    expect(() => project(plan(1, 1, { start: '1/1/2027' }), 1)).toThrow(RangeError);
  });

  it('an end before the start counts nothing', () => {
    expect(project(plan(1, 0, { period: { kind: 'until', date: '2026-12-01' } }), 1)).toMatchObject({ opportunities: 0, total: 0 });
  });
});

import { periodEnd as endOf } from './core';
describe('GOAL-SIM (Claude 4\'s read, 4): calendar months at a month\'s end', () => {
  const days = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000) + 1;
  const month = (n: number) => ({ kind: 'calendar' as const, unit: 'month' as const, count: n });
  // Claude 4's table, now right: a start a day later never ends earlier, and no day of the month is left out.
  it.each([
    ['2027-01-28', 1, '2027-02-27', 31], ['2027-01-29', 1, '2027-02-28', 31], ['2027-01-30', 1, '2027-02-28', 30],
    ['2027-01-31', 1, '2027-02-28', 29], ['2027-03-31', 1, '2027-04-30', 31], ['2026-11-29', 3, '2027-02-28', 92],
    ['2027-01-28', 3, '2027-04-27', 90], ['2027-01-31', 3, '2027-04-30', 90],
  ] as const)('%s + %i month(s) ends %s (%i days)', (start, n, end, count) => {
    expect(endOf(start, month(n))).toBe(end);
    expect(days(start, end)).toBe(count);
  });
  it('29 February 2028 and 31 December', () => {
    expect(endOf('2028-02-29', { kind: 'calendar', unit: 'year', count: 1 })).toBe('2029-02-28');
    expect(endOf('2028-01-29', month(1))).toBe('2028-02-28');
    expect(endOf('2028-01-30', month(1))).toBe('2028-02-29');
    expect(endOf('2026-12-31', month(1))).toBe('2027-01-30');
    expect(endOf('2026-12-31', { kind: 'calendar', unit: 'year', count: 1 })).toBe('2027-12-30');
    expect(endOf('2026-12-31', month(2))).toBe('2027-02-28');
  });
  it('a start a day later never ends a day earlier, all year', () => {
    let prev = endOf('2027-01-01', month(1));
    for (let d = 1; d < 365; d += 1) {
      const start = new Date(Date.UTC(2027, 0, 1 + d, 12)).toISOString().slice(0, 10);
      const end = endOf(start, month(1));
      expect(end >= prev).toBe(true);
      prev = end;
    }
  });
});

import { paceFrom as pace } from './core';
describe('GOAL-SIM (Claude 4\'s read, 5): their pace leaves out a today not yet read', () => {
  const every = (from: string, n: number, amount: number) => Array.from({ length: n }, (_, i) => ({ day: new Date(Date.parse(`${from}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10), amount }));
  it('4 pages every day, 1 to 30 January, opened on the 31st before reading: 4 a day, not 3.87', () => {
    expect(pace(every('2027-01-01', 30, 4), '2027-01-31')).toEqual({ perDay: 4, days: 30 });
  });
  it('once today has a record, today counts', () => {
    expect(pace([...every('2027-01-01', 30, 4), { day: '2027-01-31', amount: 8 }], '2027-01-31')).toEqual({ perDay: (29 * 4 + 8) / 30, days: 30 });
  });
});
