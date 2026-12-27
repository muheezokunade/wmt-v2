import { ANCHORS, actionProblems, clock, goalChange, isoDate, monthEnd, monthStart, newGoalMonth, nextMonthStart, type Action, type GoalDraft } from './goals';
import { MOST_ACTIONS, type CoachPlan } from './coachShape';

export { MOST_ACTIONS, type CoachAction, type CoachPlan, type CoachReply, type CoachSubject } from './coachShape';

/** COACH: how the app turns what the coach suggests into a goal the member can edit. */

/** An action of the plan being edited. The reason stays beside it on this screen only: save_goal is never sent it. */
export type PlanAction = Action & { reason?: string };
export type PlanDraft = Omit<GoalDraft, 'actions'> & { actions: PlanAction[]; /** They typed their own target, so the app stops counting it. */ ownTarget?: boolean };

/** With fewer days than this left, a new goal is for the next month: December's last days aren't a month to plan. */
const FEW_DAYS = 7;

/** The month the coach plans: the one a new goal would be for, or the next when that one is nearly over. */
export function coachMonth(timeZone: string | null | undefined, now = new Date()): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timeZone ?? 'Africa/Lagos' }).format(now);
  const [y = 1970, m = 1, d = 1] = today.split('-').map(Number);
  const left = new Date(y, m, 0).getDate() - d;
  return left < FEW_DAYS ? nextMonthStart(new Date(y, m - 1, d)) : newGoalMonth(timeZone);
}

/** COACH-RAMADAN: a plan with its own first and last day. Its target is for the part in its own month; the database counts the rest. */
export type Within = { starts: string; ends: string };
/** How many days an action falls on, from the goal's first day to the month's last. */
export function daysOf(action: Pick<Action, 'schedule' | 'days'>, month: string, now = new Date(), within?: Within): number {
  const starts = within ? new Date(`${within.starts}T12:00:00`) : goalChange(now, month, undefined).starts;
  if (monthStart(starts) !== month) return 0;
  const last = within && within.ends < monthEnd(month) ? within.ends : monthEnd(month);
  let count = 0;
  for (let day = starts; isoDate(day) <= last; day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) {
    const w = day.getDay();
    if (action.schedule === 'daily' || (action.schedule === 'weekdays' ? w > 0 && w < 6 : (action.days ?? []).includes(w))) count += 1;
  }
  return count;
}

/** The month's target, worked out by the app: every tick these actions can earn (each tick counts as its own amount). */
export const targetOf = (actions: Action[], month: string, now = new Date(), within?: Within): number =>
  actions.reduce((sum, a) => sum + daysOf(a, month, now, within) * (a.amount ?? 1), 0);

/** Where in the day an action falls, in minutes: the plan reads from morning to night. Prayer times are rough, only for the order. */
const AT: Record<Exclude<Action['anchor'], 'at_time'>, number> = { after_fajr: 330, morning: 480, after_zuhr: 790, after_asr: 970, after_maghrib: 1130, evening: 1170, after_isha: 1210, any_time: 1440 };
const minute = (a: Pick<Action, 'anchor' | 'at_time'>): number => {
  if (a.anchor !== 'at_time') return AT[a.anchor];
  const [h = 0, m = 0] = (a.at_time ?? '').split(':').map(Number);
  return a.at_time ? h * 60 + m : AT.any_time;
};
export const inDayOrder = <T extends Pick<Action, 'anchor' | 'at_time'>>(actions: T[]): T[] =>
  actions.map((a, i) => ({ a, i })).sort((x, y) => minute(x.a) - minute(y.a) || x.i - y.i).map(({ a }) => a);
export function dayPart(action: Pick<Action, 'anchor' | 'at_time'>): 'day' | 'evening' | 'night' | 'any' {
  const at = minute(action);
  if (at === AT.any_time) return 'any';
  return at < 300 || at >= 1200 ? 'night' : at < 1080 ? 'day' : 'evening';
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** “Evening · Sunday and Wednesday”: when first, as the plan is read down the day. */
export function dayWhen(action: Pick<Action, 'schedule' | 'days' | 'anchor' | 'at_time'>): string {
  const names = [...(action.days ?? [])].sort((a, b) => a - b).map((d) => DAYS[d]);
  const days = action.schedule === 'daily' ? 'every day' : action.schedule === 'weekdays' ? 'weekdays' : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? 'some days';
  const when = action.anchor === 'at_time' && action.at_time ? clock(action.at_time) : ANCHORS.find((a) => a.id === action.anchor)?.label ?? '';
  return `${when} · ${days}`;
}

/** COACH-BACK: which day the step is for, as the member reads it now: they may open the chat again a day later. Null when it has gone by. */
export function stepDay(on: string, timeZone: string | null | undefined, now = new Date()): 'tomorrow' | 'today' | null {
  const day = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: timeZone ?? 'Africa/Lagos' }).format(at);
  const next = new Date(`${day(now)}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return on === next.toISOString().slice(0, 10) ? 'tomorrow' : on === day(now) ? 'today' : null;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The coach's plan as a goal to edit. Nothing in it is a MUST, whatever came. */
export function planDraft(plan: CoachPlan, month: string, now = new Date(), within?: Within): PlanDraft {
  const actions: PlanAction[] = inDayOrder(plan.actions.slice(0, MOST_ACTIONS)).map((a) => ({
    title: a.title, reason: a.reason, schedule: a.schedule, days: a.schedule === 'days' ? a.days : null,
    anchor: a.anchor, at_time: a.anchor === 'at_time' ? a.at_time : null, must: false, amount: 1,
  }));
  return { month, pillar: plan.pillar, title: plan.goal, why: plan.why ?? '', target_value: targetOf(actions, month, now, within), target_unit: 'actions', actions };
}

/** After a change to the actions the app counts again, unless the member has typed a target of their own. */
export const recounted = (draft: PlanDraft, now = new Date(), within?: Within): PlanDraft =>
  draft.ownTarget ? draft : { ...draft, target_value: targetOf(draft.actions, draft.month, now, within) };

/** COACH-CHANGE: what stops new actions from going on a goal. The database refuses a name the goal already has, so it's said here, by name. */
export function newActionProblems(actions: PlanAction[], has: string[]): string[] {
  if (!actions.length) return ['Add at least one action.'];
  const twice = actions.filter((a, i) => a.title.trim() && (has.some((t) => same(t, a.title)) || actions.some((b, j) => j < i && same(a.title, b.title))));
  return [...actionProblems(actions), ...new Set(twice.map((a) => `“${a.title.trim()}” is already on this goal. Change its name, or remove it here.`))];
}

/** What to say about the plan as a whole: something they already do, or a lot at once. Counted here, never by the model. */
export function planNotes(draft: PlanDraft, already: string[]): string[] {
  const twice = draft.actions.filter((a) => already.some((t) => same(t, a.title))).map((a) => `You already have “${a.title.trim()}”. Remove it here, or keep both.`);
  const daily = already.length + draft.actions.length;
  return daily > 10 ? [...twice, `With your other goals this makes ${daily} actions. Fewer is easier to keep.`] : twice;
}
