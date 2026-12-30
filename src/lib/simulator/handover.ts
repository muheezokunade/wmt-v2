/**
 * GOAL-SIM 2: what the simulator hands to the pages that save. It writes nothing itself: a goal opens in the usual editor
 * with these filled in, and a running action opens in the usual request.
 */
import type { Action, GoalDraft } from '../goals';
import { opportunities, type SimSchedule } from './core';
import { daysForTimes, type Choice } from './explore';
import { unitKind } from './general';
import { savableAmount } from './simulable';
import { amountWords } from './words';

/** `location.state.simulated`. */
export type Simulated = {
  actionId?: string;
  amount?: number;
  schedule?: Action['schedule'];
  days?: number[] | null;
  /** A whole new goal, for /goals/new?from=simulator. */
  goal?: Omit<GoalDraft, 'month'>;
};

/** A schedule as an action keeps it. "3 times a week" becomes three days they can change. */
export function savedSchedule(s: SimSchedule): { schedule: Action['schedule']; days: number[] | null } {
  const fixed = s.kind === 'perWeek' ? daysForTimes(s.times) : s;
  return fixed.kind === 'days' ? { schedule: 'days', days: [...fixed.days] } : { schedule: fixed.kind as Action['schedule'], days: null };
}

const VERB: Partial<Record<ReturnType<typeof unitKind>, string>> = { pages: 'Read', money: 'Save' };

/** A new goal from a target worked back from. A goal's target is a month's, so it's this month's share at the rate they chose. */
export function newGoalFrom(w: { title: string; actionTitle?: string | undefined; pillar?: GoalDraft['pillar'] | undefined; unit: string; choice: Choice; rate: number; from: string; monthEnd: string }): Omit<GoalDraft, 'month'> {
  const { amount } = savableAmount(w.choice.amount);
  const kind = unitKind(w.unit);
  const said = amountWords(amount, w.unit);
  const due = opportunities(w.choice.schedule, w.from, w.monthEnd);
  return {
    pillar: w.pillar ?? (kind === 'money' ? 'work' : 'learning'),
    title: w.title,
    why: '',
    target_value: Math.max(1, Math.ceil(amount * due * w.rate - 1e-9)),
    target_unit: w.unit,
    actions: [{ title: w.actionTitle ?? (VERB[kind] ? `${VERB[kind]} ${said}` : said), ...savedSchedule(w.choice.schedule), anchor: 'any_time', at_time: null, must: false, amount }],
  };
}
