/**
 * GOAL-SIM: a WMT goal in the simulator. A goal's actions are added up only where the action's own amount is set, so a
 * tick means that much of the goal's unit (Reviewer #830 01:02, point 3). Any other action is shown on its own, as times
 * kept, never folded into a made-up total. The five prayers are left out (c790, rule 1).
 */
import { project, type SimPeriod, type SimSchedule, type SimSpan } from './core';
import { isPrayerTitle as isPrayer, simulable, type SimAction } from './simulable';

/** An action as a goal holds it (src/lib/goals.ts), with the built-in prayer's name when it is one. */
export type GoalAction = SimAction & {
  schedule: 'daily' | 'weekdays' | 'days';
  days: readonly number[] | null;
  /** How much one tick adds toward the goal's target. Unset: a tick isn't a known amount of the unit. */
  amount?: number | null;
};

export type GoalLike = { target_unit: string; actions: readonly GoalAction[] };

export function scheduleOf(action: Pick<GoalAction, 'schedule' | 'days'>): SimSchedule {
  return action.schedule === 'days' ? { kind: 'days', days: action.days ?? [] } : { kind: action.schedule };
}

export type GoalProjection = {
  unit: string;
  /** In the goal's unit, from the actions with an amount: at the rate kept, and if every one is kept. */
  total: number;
  totalIfAll: number;
  /** How many actions went into `total`. */
  counted: number;
  /** Actions shown one by one: times they'd be kept, and if every one is. */
  apart: Array<{ title: string; times: number; timesIfAll: number }>;
};

/**
 * A goal kept at a rate over a period. Null when there's nothing true to say: no action that can be simulated, or none
 * with a day to fall on.
 */
export function projectGoal(
  goal: GoalLike,
  keep: number,
  when: { start: string; period: SimPeriod; pauses?: readonly SimSpan[]; done?: number },
  isPrayerTitle?: (title: string) => boolean,
): GoalProjection | null {
  const actions = goal.actions.filter((a) => simulable(a, isPrayerTitle) && (a.schedule !== 'days' || (a.days ?? []).length > 0));
  if (!actions.length) return null;
  let total = Math.max(0, when.done ?? 0);
  let totalIfAll = total;
  let counted = 0;
  const prayers = (isPrayerTitle ?? isPrayer)(goal.target_unit);
  const apart: GoalProjection['apart'] = [];
  for (const a of actions) {
    const base = { schedule: scheduleOf(a), start: when.start, period: when.period, pauses: when.pauses };
    // A goal counted in prayers has no total: "Read 2 pages" in it isn't two prayers (GOAL-SIM 2).
    if (a.amount != null && a.amount > 0 && !prayers) {
      const r = project({ ...base, amount: a.amount }, keep);
      total += r.added;
      totalIfAll += r.addedIfAll;
      counted++;
    } else {
      const r = project({ ...base, amount: 1 }, keep);
      apart.push({ title: a.title, times: r.added, timesIfAll: r.addedIfAll });
    }
  }
  return { unit: goal.target_unit, total, totalIfAll, counted, apart };
}
