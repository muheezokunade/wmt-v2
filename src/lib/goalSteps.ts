import { dayKey } from './dayKey';
import { addDays } from './excused';
import { canFollow, daysFrom, planDays, withoutAction, type Planned, type Span, type PlanDay } from './goalPlan';
import { WHY } from './goalWhy';
import { supabase } from './supabase';
import { GoalError, actionFields, goalFields, toGoalError, amountOk, clock, ANCHORS, AMOUNT_TOP, TARGET_TOP, monthEnd, monthName, shortDay, withCommas, type Action, type Goal, type GoalDraft, type GoalTemplate } from './goals';
import { newId } from './ticks';

/**
 * GOAL-STEPS (Muheez, 2 Jan 2027): setting a goal in three steps, Goal, Actions and Plan, where an action can start after
 * another ends. Behind VITE_GOAL_STEPS, off. docs/design/goal-steps/README.md has the rules.
 */
export const goalStepsEnabled = import.meta.env.VITE_GOAL_STEPS === 'true';

export type StepAction = Action & Pick<Planned, 'key' | 'run' | 'after' | 'began'>;
export type StepsDraft = Omit<GoalDraft, 'actions'> & {
  /** "I've done all my actions": the target is every tick in the plan. */
  planned: boolean;
  actions: StepAction[];
  /** The action on its own page, not added (or not saved back) yet. */
  open?: StepAction | undefined;
  /** Others begun and not finished, set aside when another was opened. */
  half?: StepAction[] | undefined;
};

export const newAction = (more: Partial<StepAction> = {}): StepAction =>
  ({ key: newId(), title: '', schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false, run: null, after: null, ...more });
export const blankSteps = (month: string): StepsDraft =>
  ({ month, pillar: 'faith', title: '', why: '', target_value: 0, target_unit: '', planned: true, actions: [] });

/**
 * A goal kept by today's page, or a saved one. A saved action is known by its series, so what follows it can say so; one
 * with no plan runs all month, from the first day.
 */
export function asSteps(draft: GoalDraft | StepsDraft | Goal): StepsDraft {
  if ('planned' in draft) return draft;
  const planned = 'target_auto' in draft && draft.target_auto !== undefined ? draft.target_auto : Boolean(!draft.id && !(draft.target_value > 0));
  const actions = draft.actions.filter((a) => a.id || a.title.trim())
    .map((a) => newAction({ ...a, ...(a.id ? { key: a.series_id ?? a.id } : {}), run: a.for_days ?? null, after: a.after_series ?? null }));
  const keys = new Set(actions.map((a) => a.key));
  return { ...draft, planned, actions: actions.map((a) => (a.after && !keys.has(a.after) ? { ...a, after: null } : a)) };
}
/** A ready-made goal. Its number stays only when it isn't simply the count of ticks (Reviewer, 2 Jan). */
export function readyMade({ key: _key, ...goal }: GoalTemplate, month: string): StepsDraft {
  void _key;
  const [first, ...more] = goal.actions;
  return { ...asSteps({ ...goal, month }), planned: !more.length && (first?.amount ?? 1) === 1 };
}

/** "Set it again" in the month's plan: the same goal, as a new one, its dates from the 1st. */
export function setAgain(goal: Goal, month: string): StepsDraft {
  const { title, pillar, why, target_value, target_unit, ...rest } = asSteps(goal);
  const keys = new Map(rest.actions.map((a) => [a.key, newId()]));
  const actions = rest.actions.map(({ title, schedule, days, anchor, at_time, must, amount, target, excused, run, after, key }) =>
    newAction({ title, schedule, days, anchor, at_time, must, run, key: keys.get(key)!, after: after && (keys.get(after) ?? null),
      ...(rest.planned || amount === undefined ? {} : { amount }), ...(target === undefined ? {} : { target }), ...(excused === undefined ? {} : { excused }) }));
  return { ...blankSteps(month), title, pillar, why, planned: rest.planned, ...(rest.planned ? {} : { target_value, target_unit }), actions };
}

/**
 * CHANGE-REQUEST: which actions would start on another day if an admin approved this change today (it counts from
 * tomorrow). `to` null: the action goes.
 */
export function wouldMove(goal: Goal, series: string, to: Pick<Action, 'schedule' | 'days'> | null, tomorrow: string): Array<{ title: string; day: string | null }> {
  const { actions } = withBegan(asSteps(goal), goal, tomorrow);
  const span = { first: tomorrow, end: monthEnd(goal.month) };
  const next = to ? actions.map((a) => (a.key === series ? { ...a, schedule: to.schedule, days: to.days } : a)) : withoutAction(actions, series);
  const was = planDays(actions, span), now = planDays(next, span);
  return next.flatMap((a) => {
    const day = now.get(a.key)!.days[0] ?? null;
    return a.key === series || a.began || day === (was.get(a.key)!.days[0] ?? null) ? [] : [{ title: a.title, day }];
  });
}

/** What has begun, as it stands on the day changes can start: its first day, and how many of its days have gone. */
export function withBegan(draft: StepsDraft, goal: Goal, first: string): StepsDraft {
  const before = addDays(first, -1);
  const began = new Map(goal.actions.flatMap((a) => {
    const gone = (a.versions ?? [{ from: a.starts ?? first, to: null, schedule: a.schedule, days: a.days }])
      .flatMap((v) => daysFrom(v, v.from, v.to !== null && v.to < before ? v.to : before));
    return gone.length ? [[a.id, { day: gone[0]!, gone: gone.length }] as const] : [];
  }));
  const mark = (a: StepAction): StepAction => ({ ...a, began: began.get(a.id) ?? null });
  return { ...draft, actions: draft.actions.map(mark), ...(draft.open ? { open: mark(draft.open) } : {}), ...(draft.half ? { half: draft.half.map(mark) } : {}) };
}
/** What was begun on an action's own page and not added, or not saved back. One opened and left as it was isn't. */
export function unfinished({ actions, open, half = [] }: StepsDraft): StepAction[] {
  const asWritten = (a: StepAction) => JSON.stringify([a.title.trim(), a.target?.trim() ?? '', a.schedule, a.days, a.anchor, a.at_time, a.must, a.amount ?? 1, Boolean(a.excused), a.run, a.after]);
  const all = open ? (half.some((a) => a.key === open.key) ? half.map((a) => (a.key === open.key ? open : a)) : [...half, open]) : half;
  return all.filter((a) => {
    const added = actions.find((x) => x.key === a.key);
    return added ? asWritten(added) !== asWritten(a) : a.title.trim() || a.target?.trim();
  });
}
/** Opens one where they left off, and sets aside what else they'd begun. */
export function openAction(draft: StepsDraft, action: StepAction): StepsDraft {
  const half = unfinished(draft);
  const open = half.find((a) => a.key === action.key) ?? action;
  // What it was to follow can have gone, or be unable to come first now.
  const follows = open.after === null || canFollow(draft.actions, open.key).some((a) => a.key === open.after);
  return { ...draft, half, open: follows ? { ...open } : { ...open, after: draft.actions.find((a) => a.key === open.key)?.after ?? null } };
}
/** Added, saved back or removed: that one is done with, and the rest still waits. */
export const closeAction = (draft: StepsDraft, key: string, actions: StepAction[]): StepsDraft =>
  ({ ...draft, half: unfinished(draft).filter((a) => a.key !== key), actions, open: undefined });

/** Its days are all behind it: it stands as it is. */
export const isDone = (a: StepAction) => Boolean(a.began && a.run !== null && a.began.gone >= a.run);

/** "Show me an example". */
export function exampleSteps(month: string): StepsDraft {
  const research = newAction({ title: 'Market research', target: '2 hours', run: 5 });
  const build = newAction({ title: 'Build the prototype', target: '2 hours', run: 10, after: research.key });
  const test = newAction({ title: 'Test it with one person', target: '1 hour', schedule: 'weekdays', run: 5, after: build.key });
  const read = newAction({ title: 'Read about business', target: '10 pages', anchor: 'after_fajr' });
  return { ...blankSteps(month), title: 'Build and test my new product', pillar: 'work', actions: [research, build, test, read] };
}

/** The days a new goal for that month can have: from tomorrow, or its 1st, to its last day. In the member's own zone. */
export function stepsSpan(month: string, timeZone: string | null | undefined, now: Date | number = Date.now()): Span & { today: string } {
  const today = dayKey(now, timeZone ?? 'Africa/Lagos');
  const tomorrow = addDays(today, 1);
  return { today, first: month > tomorrow ? month : tomorrow, end: monthEnd(month) };
}

/** What is saved as the goal's target. Each tick is one of its actions; a saved action that counted as more still does. */
export function withTarget(draft: StepsDraft, span: Span): StepsDraft {
  if (!draft.planned) return draft;
  const actions = draft.actions.map((a) => ({ ...a, amount: a.id ? a.amount ?? 1 : 1 }));
  const plan = planDays(actions, span);
  return { ...draft, actions, target_value: actions.reduce((n, a) => n + plan.get(a.key)!.count * a.amount, 0), target_unit: 'actions' };
}

const planFields = (a: StepAction) => ({ ref: a.key, for_days: a.run, after: a.after, ...actionFields(a) });
/** The whole goal with its plan. What isn't in the list is removed. */
export async function saveSteps(spaceId: string, draft: StepsDraft): Promise<void> {
  const p = { ...goalFields(spaceId, draft), steps: true, target_auto: draft.planned, actions: draft.actions.map((a) => ({ id: a.id ?? '', ...planFields(a) })) };
  const { error, status } = await supabase().rpc('save_goal', { p });
  if (error) throw toGoalError(error, status);
}
/** ADD-ACTION: only the new ones. What they follow can be one that's saved already. */
export async function addSteps(goalId: string, actions: StepAction[]): Promise<void> {
  const { error, status } = await supabase().rpc('add_goal_actions', { p_goal: goalId, p_actions: actions.map(planFields) });
  if (error) throw toGoalError(error, status);
}
/** What a refused save says, with the actions named. */
export function refusal(error: unknown, sent: StepAction[], month: string): string {
  const reason = error instanceof GoalError ? error.reason : 'server';
  if (error instanceof GoalError && reason === 'plan_no_days') {
    const cut = sent[(error.because ?? 0) - 1], a = sent[(error.place ?? 0) - 1];
    if (cut) return cutWords(cut, month);
    if (a) return `“${a.title.trim()}” has no days left in ${monthName(month)}. Use fewer days, or start it sooner.`;
  }
  return WHY[reason] ?? WHY.server!;
}

// Words -----------------------------------------------------------------------------------

/** "Sun 3 Jan", never broken over two lines. */
export const dayWords = (day: string) => shortDay(new Date(`${day}T12:00:00`)).replace(',', '').replace(/ /g, '\u00a0');
export const daysWords = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
const FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** The week begins on Monday in what they read and tap. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0];

export function oftenWords(a: Pick<Action, 'schedule' | 'days'>): string {
  if (a.schedule === 'daily') return 'every day';
  if (a.schedule === 'weekdays') return 'Monday to Friday';
  const names = WEEK.filter((d) => a.days?.includes(d)).map((d) => FULL[d]);
  return names.length ? `on ${names.join(', ').replace(/, ([^,]*)$/, ' and $1')}` : 'no day chosen';
}
/** "2 hours, every day". */
export const whatWords = (a: Pick<Action, 'target' | 'schedule' | 'days'>) =>
  [a.target?.trim(), oftenWords(a)].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase());
export const spanWords = (days: string[]) =>
  !days.length ? 'No days left this month' : days.length === 1 ? dayWords(days[0]!) : `${dayWords(days[0]!)} to ${dayWords(days.at(-1)!)}`;
export const timeWords = (a: Pick<Action, 'anchor' | 'at_time'>) =>
  a.anchor === 'any_time' ? '' : a.anchor === 'at_time' ? (a.at_time ? clock(a.at_time) : '') : ANCHORS.find((x) => x.id === a.anchor)?.label ?? '';
/** The plan's first day, as its start is offered. */
export const firstWords = (first: string, today: string) => first === today ? 'Today' : first === addDays(today, 1) ? 'Tomorrow' : first.endsWith('-01') ? 'On the 1st' : 'On your first day';

// What's missing ---------------------------------------------------------------------------

/** What to say, and the field it's about. */
export type Missing = { say: string; field: string };
export function goalMissing(d: StepsDraft): Missing | null {
  if (d.title.trim().length < 3) return { say: 'Write your goal first.', field: '#goal-title' };
  if (d.planned) return null;
  if (!(d.target_value > 0)) return { say: 'Add the number and what you’re counting.', field: '#target-number' };
  if (d.target_value > TARGET_TOP) return { say: `The number can be up to ${withCommas(TARGET_TOP)}.`, field: '#target-number' };
  return d.target_unit.trim() ? null : { say: 'Add what you’re counting.', field: '#target-unit' };
}
export function actionMissing(a: StepAction, days: string[], planned: boolean, month: string): Missing | null {
  if (a.title.trim().length < 2) return { say: 'Write what you’ll do first.', field: '#action-title' };
  if (a.schedule === 'days' && !a.days?.length) return { say: 'Choose the days first.', field: '[data-days] button' };
  if (a.anchor === 'at_time' && !a.at_time) return { say: 'Pick a time.', field: '#action-time' };
  if (!planned && !amountOk(a)) return { say: `Each tick counts as a whole number, up to ${withCommas(AMOUNT_TOP)}.`, field: '#action-amount' };
  return days.length ? null : { say: `Pick days that fit in ${monthName(month)}.`, field: '[name="long"]:checked' };
}
/** The action it follows, when the month cuts that one short: then nothing can follow it. */
export function cutBefore(a: StepAction, actions: StepAction[], plan: Map<string, PlanDay>): StepAction | null {
  const before = actions.find((x) => x.key === a.after);
  const at = before && plan.get(before.key);
  return before && !a.began && at?.short && at.days.length ? before : null;
}
export const cutWords = (before: StepAction, month: string) => `${monthName(month)} ends before “${before.title.trim()}” is done, so nothing can follow it. Give it fewer days.`;
export function planMissing(d: StepsDraft, span: Span, adding = false): Missing | null {
  const field = '[data-add]';
  if (!d.actions.some((a) => !adding || !a.id)) return { say: 'Add at least one action.', field };
  const plan = planDays(d.actions, span);
  const at = d.actions.findIndex((a) => !(adding && a.id) && !isDone(a) && actionMissing(a, plan.get(a.key)!.days, d.planned, d.month));
  if (at < 0) return null;
  const a = d.actions[at]!;
  const cut = cutBefore(a, d.actions, plan);
  if (cut) return { say: cutWords(cut, d.month), field: `[data-action="${cut.key}"]` };
  const why = plan.get(a.key)!.days.length ? 'isn’t finished' : 'has no days left this month';
  return { say: `“${a.title.trim() || 'New action'}” ${why}. Tap it to fix it.`, field: `[data-action="${a.key}"]` };
}
