import { describe, expect, it } from 'vitest';
import { planDays } from './goalPlan';
import { asSteps, exampleSteps, isDone, planMissing, readyMade, refusal, setAgain, withBegan, withTarget, wouldMove } from './goalSteps';
import { GOAL_TEMPLATES, GoalError, goalsWithActions, lastDay, nothingCarries, startsLine, type Goal, type TaskRow } from './goals';

const JAN = '2027-01-01', FEB = '2027-02-01';
const row = (n: number, title: string, from: string, to: string | null, for_days: number | null, after: number | null, rest: Partial<TaskRow> = {}): TaskRow => ({
  id: `t${n}`, goal_id: 'g', series_id: `s${n}`, title, schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false, amount: 1, target: null,
  effective_from: from, effective_to: to, step: n, for_days, after_series: after === null ? null : `s${after}`, ...rest,
});
const goalOf = (tasks: TaskRow[], more: object = {}): Goal =>
  goalsWithActions([{ id: 'g', month: JAN, pillar: 'work', title: 'My product', why: null, target_value: 20, target_unit: 'actions', target_auto: true, position: 0, dropped_from: null, ...more }], tasks, new Set())[0]!;
const RESEARCH = row(1, 'Research', '2027-01-04', '2027-01-08', 5, null);
const BUILD = row(2, 'Build', '2027-01-09', '2027-01-18', 10, 1);
const TEST = row(3, 'Test', '2027-01-19', '2027-01-25', 5, 2, { schedule: 'weekdays' });
const READ = row(4, 'Read', '2027-01-04', null, null, null);
const PLAN = goalOf([READ, TEST, BUILD, RESEARCH]);
const at = (day: string) => new Date(`${day}T12:00:00`);

describe('a saved plan', () => {
  it('reads in its own order, and each action says where it is', () => {
    expect(PLAN.actions.map((a) => a.title)).toEqual(['Research', 'Build', 'Test', 'Read']);
    expect(PLAN.actions.map((a) => startsLine(a, at('2027-01-12')))).toEqual([' · Ended Fri 8 Jan', ' · Until Mon 18 Jan', ' · Starts Tue 19 Jan', '']);
    expect(PLAN.actions.map(lastDay)).toEqual(['2027-01-08', '2027-01-18', '2027-01-25', null]);
  });

  it('changed part way, it still began when it began', () => {
    const changed = goalOf([row(2, 'Build', '2027-01-09', '2027-01-12', null, null, { id: 'old' }), row(2, 'Build', '2027-01-13', '2027-01-20', 12, null)]);
    expect(changed.actions).toHaveLength(1);
    expect(startsLine(changed.actions[0]!, at('2027-01-12'))).toBe(' · Until Wed 20 Jan');
    expect(withBegan(asSteps(changed), changed, '2027-01-13').actions[0]!.began).toEqual({ day: '2027-01-09', gone: 4 });
  });

  it('opens with what each follows, and the days gone stay gone', () => {
    const draft = withBegan(asSteps(PLAN), PLAN, '2027-01-13');
    expect(draft.planned).toBe(true);
    expect(draft.actions.map((a) => [a.run, a.after, a.began])).toEqual([
      [5, null, { day: '2027-01-04', gone: 5 }], [10, 's1', { day: '2027-01-09', gone: 4 }], [5, 's2', null], [null, null, { day: '2027-01-04', gone: 9 }],
    ]);
    expect(draft.actions.map(isDone)).toEqual([true, false, false, false]);
    const plan = planDays(draft.actions, { first: '2027-01-13', end: '2027-01-31' });
    expect(draft.actions.map((a) => [plan.get(a.key)!.days[0], plan.get(a.key)!.days.at(-1)])).toEqual([
      ['2027-01-04', '2027-01-08'], ['2027-01-09', '2027-01-18'], ['2027-01-19', '2027-01-25'], ['2027-01-04', '2027-01-31'],
    ]);
  });

  it('an older goal keeps its number, and every action runs all month', () => {
    const old = asSteps({ ...goalOf([row(1, 'Walk', JAN, null, null, null)], { target_value: 60, target_unit: 'km' }), target_auto: false });
    expect([old.planned, old.target_value, old.target_unit, old.actions[0]!.run]).toEqual([false, 60, 'km', null]);
  });
});

describe('the target', () => {
  it('is every tick, and a saved action that counted as more still does', () => {
    const span = { first: '2027-01-03', end: '2027-01-31' };
    expect(withTarget(exampleSteps(JAN), span)).toMatchObject({ target_value: 49, target_unit: 'actions' });
    const two = asSteps(goalOf([{ ...RESEARCH, amount: 2 }]));
    expect(withTarget(two, { first: '2027-01-04', end: '2027-01-31' }).target_value).toBe(10);
  });
  it('a ready-made goal keeps its number only where it isn’t the count of ticks', () => {
    for (const t of GOAL_TEMPLATES) {
      const made = readyMade(t, FEB);
      expect(made.planned, t.title).toBe(t.actions.length === 1 && (t.actions[0]!.amount ?? 1) === 1);
      if (!made.planned) expect([made.target_value, made.target_unit], t.title).toEqual([t.target_value, t.target_unit]);
      expect(made.actions.every((a) => a.run === null && a.after === null)).toBe(true);
    }
  });
});

describe('the month’s end', () => {
  it('only a goal whose every action had its own days has nothing to carry', () => {
    expect([nothingCarries(PLAN), nothingCarries(goalOf([RESEARCH, BUILD])), nothingCarries(goalOf([]))]).toEqual([false, true, false]);
  });
  it('set again, it’s a new goal with the same plan from the 1st', () => {
    const again = setAgain(goalOf([RESEARCH, BUILD], { why: 'For my family' }), FEB);
    expect(again).toMatchObject({ month: FEB, title: 'My product', why: 'For my family', planned: true });
    expect(again.id).toBeUndefined();
    const [research, build] = again.actions;
    expect(research).not.toHaveProperty('id');
    expect(research!.key).not.toBe('s1');
    expect(build!.after).toBe(research!.key);
    const plan = planDays(again.actions, { first: FEB, end: '2027-02-28' });
    expect([plan.get(research!.key)!.days[0], plan.get(build!.key)!.days.at(-1)]).toEqual([FEB, '2027-02-15']);
  });
});

describe('a change an admin approves', () => {
  it('says what follows it would then start on', () => {
    expect(wouldMove(PLAN, 's2', { schedule: 'weekdays', days: null }, '2027-01-13')).toEqual([{ title: 'Test', day: '2027-01-21' }]);
    expect(wouldMove(PLAN, 's2', { schedule: 'daily', days: null }, '2027-01-13')).toEqual([]);
    expect(wouldMove(PLAN, 's2', null, '2027-01-13')).toEqual([{ title: 'Test', day: '2027-01-13' }]);
    expect(wouldMove(PLAN, 's2', { schedule: 'days', days: [0] }, '2027-01-13')).toEqual([{ title: 'Test', day: null }]);
    expect(wouldMove(PLAN, 's4', null, '2027-01-13')).toEqual([]);
  });
});

describe('what a refusal says', () => {
  const sent = asSteps(PLAN).actions;
  it('names the action, or the one the month cuts short', () => {
    expect(refusal(new GoalError('plan_no_days', 3), sent, JAN)).toBe('“Test” has no days left in January. Use fewer days, or start it sooner.');
    expect(refusal(new GoalError('plan_no_days', 3, 2), sent, JAN)).toBe('January ends before “Build” is done, so nothing can follow it. Give it fewer days.');
    expect(refusal(new GoalError('network'), sent, JAN)).toContain('No connection');
    expect(refusal(new Error('?'), sent, JAN)).toBeTruthy();
  });
  it('the page says it before they save', () => {
    const d = exampleSteps(JAN);
    d.actions[1]!.run = 31;
    expect(planMissing(d, { first: '2027-01-03', end: '2027-01-31' })!.say).toBe('January ends before “Build the prototype” is done, so nothing can follow it. Give it fewer days.');
  });
});
