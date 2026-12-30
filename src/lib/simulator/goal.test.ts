// GOAL-SIM: a goal's actions, the editor's line, and a pace from the record (Reviewer #830 01:02).
import { describe, expect, it } from 'vitest';
import { paceFrom } from './core';
import { projectGoal, type GoalAction } from './goal';
import { editorLine, keepWords } from './words';

const year = { start: '2027-01-01', period: { kind: 'calendar', unit: 'year', count: 1 } } as const;
const act = (title: string, more: Partial<GoalAction> = {}): GoalAction => ({ title, schedule: 'daily', days: null, ...more });

describe('GOAL-SIM: a goal with several actions', () => {
  it('adds up only the actions whose amount is in the goal\'s unit; the others are shown one by one', () => {
    const p = projectGoal({ target_unit: 'pages', actions: [act('Read 3 pages', { amount: 3 }), act('Read 2 more', { amount: 2 }), act('Talk about it', { schedule: 'days', days: [5] })] }, 0.8, year)!;
    expect(p.counted).toBe(2);
    expect(p.total).toBeCloseTo(5 * 365 * 0.8, 9);
    expect(p.totalIfAll).toBe(1825);
    expect(p.apart).toEqual([{ title: 'Talk about it', times: expect.closeTo(53 * 0.8, 9), timesIfAll: 53 }]);
  });

  it('what is already done is added once', () => {
    expect(projectGoal({ target_unit: 'pages', actions: [act('Read', { amount: 1 })] }, 1, { ...year, done: 40 })!.total).toBe(405);
  });

  it('prayers are left out; with nothing else, there\'s nothing to say', () => {
    expect(projectGoal({ target_unit: 'prayers', actions: [act('Fajr', { builtin: 'fajr', amount: 1 })] }, 0.8, year)).toBeNull();
    expect(projectGoal({ target_unit: 'pages', actions: [act('Choose days, none chosen', { schedule: 'days', days: [], amount: 3 })] }, 0.8, year)).toBeNull();
    const p = projectGoal({ target_unit: 'x', actions: [act('Isha', { amount: 1 }), act('Read', { amount: 1 })] }, 1, year, (t) => t === 'Isha')!;
    expect(p.counted).toBe(1);
  });

  it('a goal counted in prayers has no total from its other actions', () => {
    const p = projectGoal({ target_unit: 'prayers on time', actions: [act('Pray Fajr on time', { amount: 1 }), act('Read 2 pages', { amount: 1 })] }, 1, year)!;
    expect(p).toMatchObject({ total: 0, counted: 0, apart: [{ title: 'Read 2 pages', timesIfAll: 365 }] });
    expect(editorLine(p)).toBeNull();
  });
});

describe('GOAL-SIM: the goal editor\'s line', () => {
  it('the realistic number first, then every one', () => {
    const p = projectGoal({ target_unit: 'pages', actions: [act('Read 3 pages', { amount: 3 })] }, 0.8, year);
    expect(editorLine(p)).toBe('About 876 pages in a year if you keep 8 days in 10. 1,095 if you keep every day.');
  });

  it('"every time" for an action that isn\'t daily', () => {
    const p = projectGoal({ target_unit: 'lessons', actions: [act('One lesson', { schedule: 'days', days: [1, 3, 5], amount: 1 })] }, 0.8, year);
    expect(editorLine(p, 0.8, false)).toMatch(/if you keep every time\.$/);
  });

  it('goes away when there is nothing true to say: no amount, no days, only prayers', () => {
    expect(editorLine(projectGoal({ target_unit: 'pages', actions: [act('Read')] }, 0.8, year))).toBeNull();
    expect(editorLine(projectGoal({ target_unit: 'pages', actions: [act('Read', { schedule: 'days', days: [], amount: 2 })] }, 0.8, year))).toBeNull();
    expect(editorLine(projectGoal({ target_unit: 'prayers', actions: [act('Fajr', { builtin: 'fajr', amount: 1 })] }, 0.8, year))).toBeNull();
  });

  it('"how often you keep it" in days in 10', () => {
    expect(keepWords(0.8)).toBe('8 days in 10');
    expect(keepWords(0.6)).toBe('6 days in 10');
    expect(keepWords(1)).toBe('every day');
    expect(keepWords(0)).toBe('0 days in 10');
  });
});

describe('GOAL-SIM: a pace from the record (1b)', () => {
  const run = (from: string, n: number, amount: (i: number) => number) =>
    Array.from({ length: n }, (_, i) => ({ day: new Date(Date.parse(`${from}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10), amount: amount(i) }));

  it('the last 30 days\' pages divided by 30; empty days count as nothing', () => {
    const recs = run('2027-01-01', 40, (i) => (i % 2 ? 0 : 4)).filter((r) => r.amount > 0);
    expect(paceFrom(recs, '2027-02-09')).toEqual({ perDay: 60 / 30, days: 30 });
  });

  it('by the days since the first record when that\'s fewer than 30, and nothing before 14 days', () => {
    expect(paceFrom(run('2027-01-01', 20, () => 3), '2027-01-20')).toEqual({ perDay: 3, days: 20 });
    expect(paceFrom(run('2027-01-01', 13, () => 3), '2027-01-13')).toBeNull();
    expect(paceFrom([], '2027-01-13')).toBeNull();
    expect(paceFrom(run('2027-02-01', 20, () => 3), '2027-01-20')).toBeNull();
  });
});
