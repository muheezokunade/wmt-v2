import { goalChange, isoDate, monthEnd, monthStart, newGoalMonth, nextMonthStart, type Action, type Anchor, type GoalDraft, type Pillar, type Schedule } from './goals';

/**
 * COACH: what the coach may suggest, and how the app turns it into a goal. The Worker (workers/coach) sends this shape and
 * nothing else. It never holds a target, a date or a MUST: those are the app's and the member's.
 */
export type CoachAction = { title: string; reason: string; schedule: Schedule; days: number[] | null; anchor: Anchor; at_time: string | null };
export type CoachPlan = { goal: string; pillar: Pillar; actions: CoachAction[] };
/** Why the coach leaves something to a person. The words the member reads are ours, in lib/coachWords.ts. */
export type CoachSubject = 'religion' | 'health' | 'law' | 'money' | 'other';
export type CoachReply =
  | { kind: 'ask'; say: string; choices: string[] }
  | { kind: 'plan'; say: string; plan: CoachPlan }
  | { kind: 'refer'; about: CoachSubject }
  /** All they typed was private (excused days): none of it was kept or sent. */
  | { kind: 'private' }
  | { kind: 'distress' };

/** An action of the plan being edited. The reason stays beside it on this screen only: save_goal is never sent it. */
export type PlanAction = Action & { reason?: string };
export type PlanDraft = Omit<GoalDraft, 'actions'> & { actions: PlanAction[]; /** They typed their own target, so the app stops counting it. */ ownTarget?: boolean };

export const MOST_ACTIONS = 5;
/** With fewer days than this left, a new goal is for the next month: December's last days aren't a month to plan. */
const FEW_DAYS = 7;

/** The month the coach plans: the one a new goal would be for, or the next when that one is nearly over. */
export function coachMonth(timeZone: string | null | undefined, now = new Date()): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timeZone ?? 'Africa/Lagos' }).format(now);
  const [y = 1970, m = 1, d = 1] = today.split('-').map(Number);
  const left = new Date(y, m, 0).getDate() - d;
  return left < FEW_DAYS ? nextMonthStart(new Date(y, m - 1, d)) : newGoalMonth(timeZone);
}

/** How many days an action falls on, from the goal's first day to the month's last. */
export function daysOf(action: Pick<Action, 'schedule' | 'days'>, month: string, now = new Date()): number {
  const { starts } = goalChange(now, month, undefined);
  if (monthStart(starts) !== month) return 0;
  const last = monthEnd(month);
  let count = 0;
  for (let day = starts; isoDate(day) <= last; day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) {
    const w = day.getDay();
    if (action.schedule === 'daily' || (action.schedule === 'weekdays' ? w > 0 && w < 6 : (action.days ?? []).includes(w))) count += 1;
  }
  return count;
}

/** The month's target, worked out by the app: every tick these actions can earn (each tick counts as its own amount). */
export const targetOf = (actions: Action[], month: string, now = new Date()): number =>
  actions.reduce((sum, a) => sum + daysOf(a, month, now) * (a.amount ?? 1), 0);

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The coach's plan as a goal to edit. Nothing in it is a MUST, whatever came. */
export function planDraft(plan: CoachPlan, month: string, now = new Date()): PlanDraft {
  const actions: PlanAction[] = plan.actions.slice(0, MOST_ACTIONS).map((a) => ({
    title: a.title, reason: a.reason, schedule: a.schedule, days: a.schedule === 'days' ? a.days : null,
    anchor: a.anchor, at_time: a.anchor === 'at_time' ? a.at_time : null, must: false, amount: 1,
  }));
  return { month, pillar: plan.pillar, title: plan.goal, why: '', target_value: targetOf(actions, month, now), target_unit: 'actions', actions };
}

/** After a change to the actions the app counts again, unless the member has typed a target of their own. */
export const recounted = (draft: PlanDraft, now = new Date()): PlanDraft =>
  draft.ownTarget ? draft : { ...draft, target_value: targetOf(draft.actions, draft.month, now) };

/** What to say about the plan as a whole: something they already do, or a lot at once. Counted here, never by the model. */
export function planNotes(draft: PlanDraft, already: string[]): string[] {
  const twice = draft.actions.filter((a) => already.some((t) => same(t, a.title))).map((a) => `You already have “${a.title.trim()}”. Remove it here, or keep both.`);
  const daily = already.length + draft.actions.length;
  return daily > 10 ? [...twice, `With your other goals this makes ${daily} actions. Fewer is easier to keep.`] : twice;
}
