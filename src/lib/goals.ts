import { dayKey } from './dayKey';
import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { newId } from './ticks';

/** Goals and daily actions (D-01, 07 App Spec C1 and C7). Writes go through database functions. */

export type Pillar = 'faith' | 'health' | 'learning' | 'work';
export type Schedule = 'daily' | 'weekdays' | 'days';
export type Anchor =
  | 'morning'
  | 'after_fajr'
  | 'after_zuhr'
  | 'after_asr'
  | 'after_maghrib'
  | 'after_isha'
  | 'evening'
  | 'any_time'
  | 'at_time';

export const PILLARS: Array<{ id: Pillar; label: string }> = [
  { id: 'faith', label: 'Faith' },
  { id: 'health', label: 'Health' },
  { id: 'learning', label: 'Learning' },
  { id: 'work', label: 'Work' },
];

export const ANCHORS: Array<{ id: Anchor; label: string }> = [
  { id: 'any_time', label: 'Any time' },
  { id: 'morning', label: 'Morning' },
  { id: 'after_fajr', label: 'After Fajr' },
  { id: 'after_zuhr', label: 'After Zuhr' },
  { id: 'after_asr', label: 'After Asr' },
  { id: 'after_maghrib', label: 'After Maghrib' },
  { id: 'after_isha', label: 'After Isha' },
  { id: 'evening', label: 'Evening' },
  { id: 'at_time', label: 'At a time' },
];

export const SCHEDULES: Array<{ id: Schedule; label: string }> = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekdays', label: 'Weekdays' },
  { id: 'days', label: 'Choose days' },
];

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export type Action = {
  id?: string;
  title: string;
  schedule: Schedule;
  days: number[] | null;
  anchor: Anchor;
  at_time: string | null; // "HH:MM"
  must: boolean;
  /** Dec-41: how much one tick adds toward the goal's target (1 when not set). */
  amount?: number;
  /** GOAL-REF: the daily target, e.g. "15-20 mins" (shown only; nothing scores it). */
  target?: string | null;
  /** EXCUSED-2: a sister's "Excused-days action", set aside on her excused days. */
  excused?: boolean;
  /** A saved action's first day, "YYYY-MM-DD". Never sent back. */
  starts?: string;
  /** CHANGE-REQUEST: the action across its versions (tasks.series_id), to show her requests on it. */
  series_id?: string;
  /** GOAL-STEPS, as saved: on how many days (null: all month), the action it follows, and its versions in this goal. */
  for_days?: number | null;
  after_series?: string | null;
  versions?: ActionVersion[];
};

/** One stretch of a saved action's days: an action changed part way has more than one. */
export type ActionVersion = Pick<Action, 'schedule' | 'days'> & { from: string; to: string | null };

export type Goal = {
  id: string;
  month: string; // "YYYY-MM-01"
  pillar: Pillar;
  title: string;
  why: string | null;
  target_value: number;
  target_unit: string;
  position: number;
  dropped_from: string | null;
  /** The goal of the month before that this one carries on. */
  kept_from?: string | null;
  /** GOAL-STEPS: the target is every tick in its plan, worked out by the database. */
  target_auto?: boolean;
  /** Each action's latest version. */
  actions: Action[];
};

export type GoalDraft = Omit<Goal, 'id' | 'position' | 'dropped_from' | 'kept_from' | 'target_auto'> & { id?: string; /** OWN-IDS: a new goal's id, from its first save on. */ new_id?: string };

// Dates -----------------------------------------------------------------------------------

/** "YYYY-MM-DD" for a local date. */
export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function monthStart(d: Date): string {
  return isoDate(new Date(d.getFullYear(), d.getMonth(), 1));
}

export function nextMonthStart(d: Date): string {
  return isoDate(new Date(d.getFullYear(), d.getMonth() + 1, 1));
}

export function daysLeftInMonth(d: Date): number {
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return last - d.getDate();
}

export function monthName(iso: string, style: 'long' | 'short' = 'long'): string {
  const [y, m] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { month: style }).format(new Date(y ?? 2026, (m ?? 1) - 1, 1));
}

/** "Tue 1 Dec": the day changes start. */
export function shortDay(d: Date): string {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(d);
}

// When goals can change (DEC-29, 07 C7) ----------------------------------------------------
// Adding a goal: any time; it starts the next day (or on the 1st when it is for next month).
// Changing or dropping a goal, and Keep / Change / Drop in Plan the month: only from noon on the
// last day of a month to noon on the 1st, member's time. That window belongs to the month that
// starts on that 1st; changes made in it start on that 1st. The database enforces the same.

const atNoon = (y: number, m: number, d: number) => new Date(y, m, d, 12, 0, 0, 0);

export type GoalWindow = {
  /** "YYYY-MM-01": the month this window (open now, or the next one) belongs to. */
  month: string;
  open: boolean;
  opens: Date;
  closes: Date;
};

export function goalWindow(now: Date): GoalWindow {
  const y = now.getFullYear();
  const m = now.getMonth();
  const lastDay = new Date(y, m + 1, 0).getDate();
  // On the 1st before noon: this month's window, open.
  if (now.getDate() === 1 && now < atNoon(y, m, 1)) {
    return { month: isoDate(new Date(y, m, 1)), open: true, opens: atNoon(y, m - 1, new Date(y, m, 0).getDate()), closes: atNoon(y, m, 1) };
  }
  // Otherwise the next window is next month's: opens at noon on this month's last day.
  const opens = atNoon(y, m, lastDay);
  return { month: isoDate(new Date(y, m + 1, 1)), open: now >= opens, opens, closes: atNoon(y, m + 1, 1) };
}

export function tomorrowOf(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
}

/** Can this goal (or a new one, goal undefined) for `month` be saved now, and when would it start? */
export function goalChange(now: Date, month: string, goal: Pick<Goal, 'id'> | undefined, opened: Date | null = null): { allowed: boolean; starts: Date } {
  const [y = 1970, m = 1] = month.split('-').map(Number);
  const first = new Date(y ?? now.getFullYear(), (m ?? 1) - 1, 1);
  if (!goal) {
    const tomorrow = tomorrowOf(now);
    return { allowed: true, starts: first > tomorrow ? first : tomorrow };
  }
  const win = goalWindow(now);
  if (win.open && win.month === month) return { allowed: true, starts: first };
  // GOAL-WINDOW-OWNER: opened by the owner (openingStarts). From tomorrow, never the 1st or a day that has begun.
  return opened ? { allowed: true, starts: opened } : { allowed: false, starts: first };
}

/**
 * The month a new goal is for. Actions start tomorrow (DEC-29), so it's tomorrow's month: on the last day of a month, the
 * next one. Tomorrow in the member's own time zone, not the phone's or UTC (audit, 6 Dec).
 */
export function newGoalMonth(timeZone: string | null | undefined): string {
  const tomorrow = dayKey(Date.now() + 86_400_000, timeZone ?? 'Africa/Lagos');
  return `${tomorrow.slice(0, 7)}-01`;
}

/** GOAL-SAVED: "tomorrow, Fri 1 Jan", or "on Fri 1 Jan" for a day further off. */
export function startDay(starts: Date, now: Date): string {
  return `${starts.toDateString() === tomorrowOf(now).toDateString() ? 'tomorrow, ' : 'on '}${shortDay(starts)}`;
}

/** ADD-ACTION: the day an action added now to that month's goal would start; null when the month has no day left for it. */
export function addStarts(now: Date, month: string): Date | null {
  const { starts } = goalChange(now, month, undefined);
  return monthStart(starts) === month ? starts : null;
}

/**
 * The one sentence about when goals change (UX-GOALS, M-33), the same on Goals, Edit goal and Plan the month.
 * On the month's last day an action has no day left to start on, so only a goal is offered (`canAdd` false).
 */
export function windowSentence(win: GoalWindow, canAdd = true): string {
  return `You can change or drop goals between noon on ${shortDay(win.opens)} and noon on ${shortDay(win.closes)}. You can add a goal${canAdd ? ' or an action' : ''} any time.`;
}

/**
 * Why a saved goal can't be changed now, and when it can (M-35). A goal is set for its month: the next window changes
 * the copy that carries on into the month after it, unless the goal is already for that month.
 */
export function lockedLine(now: Date, month: string): string {
  const win = goalWindow(now);
  const from = `from noon on ${shortDay(win.opens)}`;
  if (win.month === month) return `You can change this goal ${from}.`;
  if (win.open) return `This goal is set for ${monthName(month)}. Plan ${monthName(win.month)} to change it.`;
  return `This goal is set for ${monthName(month)}. You can change it for ${monthName(win.month)} ${from}.`;
}

/** How much of the month has gone, today included: 71 on 22 December (N-41). */
export function monthGone(now: Date): number {
  return Math.round((now.getDate() * 100) / (now.getDate() + daysLeftInMonth(now)));
}

/** The first day a month's review can be saved: 3 days before the month ends (the database's rule). */
export function reviewOpens(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth() + 1, -2);
}

// Templates (07 C7: Plan the month adds new goals from templates) ---------------------------
// From the canvas: the Edit goal example and the First 10 days launchpad actions. Targets are
// starting points; the member edits everything before saving.

export type GoalTemplate = Omit<GoalDraft, 'month'> & { key: string };

export const GOAL_TEMPLATES: GoalTemplate[] = [
  {
    key: 'salah',
    pillar: 'faith',
    title: 'Pray all five on time',
    why: '',
    target_value: 150,
    target_unit: 'prayers on time',
    actions: [
      { title: 'Pray Fajr on time', schedule: 'daily', days: null, anchor: 'at_time', at_time: '05:30', must: true },
      { title: "Read 2 pages of Qur'an", schedule: 'daily', days: null, anchor: 'after_fajr', at_time: null, must: false },
      { title: 'Evening muhasabah', schedule: 'daily', days: null, anchor: 'at_time', at_time: '21:30', must: false },
    ],
  },
  {
    key: 'quran',
    pillar: 'faith',
    title: "Read Qur'an every day",
    why: '',
    target_value: 60,
    target_unit: 'pages',
    actions: [{ title: "Read 2 pages of Qur'an", schedule: 'daily', days: null, anchor: 'after_fajr', at_time: null, must: false, amount: 2 }],
  },
  {
    key: 'walk',
    pillar: 'health',
    title: 'Walk every day',
    why: '',
    target_value: 30,
    target_unit: 'walks',
    actions: [{ title: 'Walk for 20 minutes', schedule: 'daily', days: null, anchor: 'after_asr', at_time: null, must: false }],
  },
  {
    key: 'sleep',
    pillar: 'health',
    title: 'Sleep earlier',
    why: '',
    target_value: 30,
    target_unit: 'nights',
    actions: [{ title: 'Phone away by 10pm', schedule: 'daily', days: null, anchor: 'evening', at_time: null, must: false }],
  },
  {
    key: 'focus',
    pillar: 'work',
    title: 'Do focused work',
    why: '',
    target_value: 20,
    target_unit: 'focused sessions',
    actions: [{ title: 'One focused work session', schedule: 'weekdays', days: null, anchor: 'morning', at_time: null, must: false }],
  },
];

// Labels ----------------------------------------------------------------------------------

export function clock(time: string): string {
  const [h = 0, m = 0] = time.split(':').map(Number);
  const suffix = h >= 12 ? 'pm' : 'am';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')}${suffix}`;
}

/**
 * " · Starts Thu 11 Feb" until a new action's first day (Today doesn't show it before then). Not in the change
 * window: there a later version of an action that already counts would say it too.
 */
export function startsLine(action: Pick<Action, 'starts' | 'for_days' | 'versions'>, now: Date): string {
  const say = (day: string) => shortDay(new Date(`${day}T12:00:00`)), today = isoDate(now);
  const first = firstDay(action), last = lastDay(action);
  if (first && first > today && !goalWindow(now).open) return ` · Starts ${say(first)}`;
  return !last || (first ?? '') > today ? '' : ` · ${last < today ? 'Ended' : 'Until'} ${say(last)}`;
}
/** The action's first day in its goal. Changed part way, `starts` is only when it changed. */
export const firstDay = (action: Pick<Action, 'starts' | 'versions'>) =>
  (action.versions ?? []).reduce<string | undefined>((day, v) => (!day || v.from < day ? v.from : day), action.starts);
/** GOAL-STEPS: the last day of an action that runs for some of the month; null, it runs to the month's end. */
export const lastDay = (action: Pick<Action, 'for_days' | 'versions'>) =>
  (action.for_days ?? null) === null ? null : (action.versions ?? []).reduce<string | null>((day, v) => (v.to && (!day || v.to > day) ? v.to : day), null);
/** Every action had its own number of days, so the month's end leaves nothing to carry on. */
export const nothingCarries = (goal: Pick<Goal, 'actions'>) => goal.actions.length > 0 && goal.actions.every((a) => (a.for_days ?? null) !== null);

/** "Daily · 5:24am", "Weekdays · after Fajr", "Mon, Thu · evening" (canvas Edit goal). */
export function actionWhen(action: Pick<Action, 'schedule' | 'days' | 'anchor' | 'at_time'>): string {
  const how =
    action.schedule === 'daily'
      ? 'Daily'
      : action.schedule === 'weekdays'
        ? 'Weekdays'
        : (action.days ?? []).map((d) => WEEKDAYS[d]).join(', ') || 'Some days';
  const when =
    action.anchor === 'at_time' && action.at_time
      ? clock(action.at_time)
      : action.anchor === 'any_time'
        ? 'any time'
        : (ANCHORS.find((a) => a.id === action.anchor)?.label ?? '').replace(/^After/, 'after').replace(/^Morning/, 'morning').replace(/^Evening/, 'evening');
  return `${how} · ${when}`;
}

// Reading ---------------------------------------------------------------------------------

export type TaskRow = Omit<Action, 'versions'> & { id: string; goal_id: string; series_id: string; effective_from: string; effective_to: string | null; step?: number | null };

/** GOAL-STEPS: the plan is read only with the switch on, as the switch and its columns go live together. Each list is
 *  plain text, so the old-app check (scripts/schema-compat) can read it. */
const PLANS = import.meta.env.VITE_GOAL_STEPS === 'true';

export const goalsKey = (spaceId: string, userId: string, month: string) => ['goals', spaceId, userId, month] as const;

/** The member's goals for a month, with each action's latest version. */
export async function fetchGoals(spaceId: string, userId: string, month: string): Promise<Goal[]> {
  const db = supabase();
  const { data: goals, error } = await db
    .from('goals')
    .select(PLANS
      ? 'id, month, pillar, title, why, target_value, target_unit, position, dropped_from, kept_from, target_auto'
      : 'id, month, pillar, title, why, target_value, target_unit, position, dropped_from, kept_from')
    .eq('space_id', spaceId)
    .eq('owner_id', userId)
    .eq('month', month)
    .is('dropped_from', null)
    .order('position');
  if (error) throw error;
  if (!goals?.length) return [];
  const { data: tasks, error: taskError } = await db
    .from('tasks')
    .select(PLANS
      ? 'id, goal_id, series_id, title, schedule, days, anchor, at_time, must, amount, target, effective_from, effective_to, for_days, after_series, step'
      : 'id, goal_id, series_id, title, schedule, days, anchor, at_time, must, amount, target, effective_from, effective_to')
    .in('goal_id', (goals as unknown as Array<{ id: string }>).map((g) => g.id))
    .order('created_at');
  if (taskError) throw taskError;
  // EXCUSED-PRIVATE (21 Dec): the flag isn't readable from tasks by anyone; she reads her own marks here.
  const { data: marked, error: markedError } = await db.rpc('my_excused_actions');
  if (markedError) throw markedError;
  const excusedIds = new Set(((marked ?? []) as Array<string | { my_excused_actions: string }>).map((m) => (typeof m === 'string' ? m : m.my_excused_actions)));
  return goalsWithActions(goals as unknown as Array<Omit<Goal, 'actions'>>, (tasks ?? []) as unknown as TaskRow[], excusedIds);
}

/** The goals with their actions for the month, from the rows the database gave (the dev preview's ?moved uses it too). */
export function goalsWithActions(goals: Array<Omit<Goal, 'actions'>>, tasks: TaskRow[], excusedIds: Set<string>): Goal[] {
  return goals.map((g) => ({
    ...g,
    actions: monthActions(tasks, g.id, g.month).map((t) => ({
      id: t.id, series_id: t.series_id, title: t.title, schedule: t.schedule, days: t.days, anchor: t.anchor, must: t.must,
      amount: t.amount ?? 1, target: t.target ?? null,
      // MOVED-ACTIONS: my_excused_actions() only lists actions with no end date, so for one that ends with the month
      // (a moved member's December) the mark isn't known here. Leave it unknown, so saving never sends "off" and clears it.
      // A plan's action (GOAL-STEPS) ends before the month does, and may not be listed either.
      excused: t.effective_to === null || excusedIds.has(t.id) ? excusedIds.has(t.id) : undefined,
      starts: t.effective_from, at_time: t.at_time ? t.at_time.slice(0, 5) : null,
      ...(t.for_days === undefined ? {} : {
        for_days: t.for_days, after_series: t.after_series ?? null,
        versions: tasks.filter((v) => v.goal_id === g.id && v.series_id === t.series_id && (v.effective_to === null || v.effective_to >= v.effective_from))
          .map((v) => ({ from: v.effective_from, to: v.effective_to, schedule: v.schedule, days: v.days })).sort((a, b) => a.from.localeCompare(b.from)),
      }),
    })),
  }));
}

/** The last day of a month, from its first ('2026-12-01' → '2026-12-31'). */
export function monthEnd(month: string): string {
  const [y = 1970, m = 1] = month.split('-').map(Number);
  return isoDate(new Date(y, m, 0));
}

/**
 * MOVED-ACTIONS (23 Dec): a goal's actions for its month: each action's newest version (by series), if it has no end
 * date or runs to the month's last day or later. The move gave moved members' December actions an end date of
 * 31 December, so keeping only those with no end date showed none. An action replaced or deleted mid-month ends before
 * the month does, so it stays hidden. GOAL-STEPS: one with a number of days (`for_days`) is the plan's, even once its days
 * are done; a version that was replaced or removed has lost that number. A plan's actions come in its own order.
 */
export function monthActions<T extends { goal_id: string; series_id: string; effective_from: string; effective_to: string | null; for_days?: number | null; step?: number | null }>(rows: T[], goalId: string, month: string): T[] {
  const last = monthEnd(month);
  const newest = new Map<string, T>();
  for (const t of rows) {
    if (t.goal_id !== goalId || (t.effective_to !== null && t.effective_to < last && (t.for_days ?? null) === null)) continue;
    const seen = newest.get(t.series_id);
    if (!seen || t.effective_from >= seen.effective_from) newest.set(t.series_id, t);
  }
  return rows.filter((t) => newest.get(t.series_id) === t).sort((a, b) => (a.step ?? Infinity) === (b.step ?? Infinity) ? 0 : (a.step ?? Infinity) - (b.step ?? Infinity));
}

/** D-15 follow-up: ticks toward each goal this month (each ticked action counts 1, at once). */
export const goalProgressKey = (spaceId: string, userId: string, month: string) => ['goal-progress', spaceId, userId, month] as const;

export function useGoalProgress(spaceId: string | null, userId: string | null, month: string) {
  return useQuery({
    queryKey: goalProgressKey(spaceId ?? 'none', userId ?? 'none', month),
    enabled: Boolean(spaceId && userId),
    queryFn: async () => {
      const { data, error } = await supabase().rpc('my_goal_progress', { p_space: spaceId, p_month: month });
      if (error) throw error;
      return new Map(((data ?? []) as Array<{ goal_id: string; ticks: number }>).map((r) => [r.goal_id, r.ticks]));
    },
  });
}

/** A goal's percentage of its target, 0 to 100 (HIT at 80, DEC-11). */
export function goalPercent(ticks: number, target: number): number {
  return target > 0 ? Math.min(100, Math.floor((ticks * 100) / target)) : 0;
}

/** The month: the average of its goals' percentages, each capped at 100. */
export function monthPercent(goals: Goal[], ticks: Map<string, number>): number {
  if (!goals.length) return 0;
  return Math.floor(goals.reduce((sum, g) => sum + goalPercent(ticks.get(g.id) ?? 0, g.target_value), 0) / goals.length);
}

export function useGoals(spaceId: string | null, userId: string | null, month: string, wanted = true) {
  return useQuery({
    queryKey: goalsKey(spaceId ?? '', userId ?? '', month),
    enabled: Boolean(spaceId && userId) && wanted,
    queryFn: () => fetchGoals(spaceId as string, userId as string, month),
  });
}

/** Months before this one that have goals, newest first (Archive). */
export function usePastMonths(spaceId: string | null, userId: string | null, before: string) {
  return useQuery({
    queryKey: ['goal-months', spaceId, userId, before],
    enabled: Boolean(spaceId && userId),
    queryFn: async () => {
      const { data, error } = await supabase()
        .from('goals')
        .select('month')
        .eq('space_id', spaceId as string)
        .eq('owner_id', userId as string)
        .lt('month', before)
        .order('month', { ascending: false });
      if (error) throw error;
      const counts = new Map<string, number>();
      for (const row of data ?? []) counts.set(row.month as string, (counts.get(row.month as string) ?? 0) + 1);
      return [...counts.entries()].map(([month, goals]) => ({ month, goals }));
    },
  });
}

// Writing ---------------------------------------------------------------------------------

export type GoalFailure =
  | 'needs_an_action'
  | 'month_closed'
  | 'goal_not_found'
  | 'not_a_member'
  | 'edit_window_closed'
  | 'already_there'
  | 'no_days_left'
  | 'plan_no_days'
  | 'plan_refused'
  | 'invalid'
  | 'space_paused'
  | 'network'
  /** Our side failed (or answered with something we don't know): nothing was wrong with the goal. */
  | 'server'
  /** The sign-in has run out. */
  | 'not_signed_in';

export class GoalError extends Error {
  readonly reason: GoalFailure;
  /** plan_no_days: the action's place in the list, from 1, and the one that the month cuts short, when that's why. */
  readonly place: number | undefined;
  readonly because: number | undefined;
  constructor(reason: GoalFailure, place?: number, because?: number) {
    super(reason);
    this.place = place;
    this.because = because;
    this.reason = reason;
    this.name = 'GoalError';
  }
}

export function toGoalError(error: { message: string; code?: string; details?: string | null; hint?: string | null }, status: number): GoalError {
  if (error.message.includes('plan_no_days')) return new GoalError('plan_no_days', Number(error.details) || undefined, Number(error.hint) || undefined);
  if (/plan_(bad_days|bad_after|endless|loop)/.test(error.message)) return new GoalError('plan_refused');
  const known = (['needs_an_action', 'month_closed', 'goal_not_found', 'not_a_member', 'edit_window_closed', 'already_there', 'no_days_left', 'space_paused'] as const).find((r) =>
    error.message.includes(r),
  );
  if (known) return new GoalError(known);
  if (status === 0) return new GoalError('network');
  if (status === 401 || /jwt/i.test(error.message)) return new GoalError('not_signed_in');
  // Only the database turning down what was typed is "invalid": a check or a value it can't take (22xxx, 23xxx).
  if (status >= 400 && status < 500 && /^2[23]/.test(error.code ?? '')) return new GoalError('invalid');
  return new GoalError('server');
}

/**
 * The months a goal chosen in the welcome steps can be in: the one a new goal is for and, on a month's last day, this one
 * too, since what was chosen before today is still in it until it carries on at noon.
 */
export function startingGoalMonths(timeZone: string | null | undefined): string[] {
  const today = dayKey(new Date(), timeZone ?? 'Africa/Lagos');
  return [...new Set([`${today.slice(0, 7)}-01`, newGoalMonth(timeZone)])];
}

/** The titles of the member's goals for those months (onboarding uses it so pressing twice saves nothing twice). */
export async function myGoalTitles(spaceId: string, userId: string, months: string[]): Promise<string[]> {
  const { data, error } = await supabase().from('goals').select('title').eq('space_id', spaceId).eq('owner_id', userId).in('month', months);
  if (error) throw error;
  return [...new Set((data ?? []).map((goal: { title: string }) => goal.title.trim()))];
}

/** BIG-NUMBERS: the most a month's target can be, and the most one tick can count as. The database checks the same. */
export const TARGET_TOP = 100_000_000;
export const AMOUNT_TOP = 1_000_000;
/** 500000 as "500,000". */
export const withCommas = (n: number) => n.toLocaleString('en-GB');
/** What was typed, as a number. 0 when it isn't a whole one: "2.5" is never 25, and never quietly 2. */
export const wholeNumber = (typed: string) => (/\.\d/.test(typed) ? 0 : Number(typed.replace(/\D/g, '')));

/** What the database is sent for one action. */
export function actionFields(a: Action) {
  return {
    title: a.title.trim(),
    schedule: a.schedule,
    days: a.schedule === 'days' ? (a.days ?? []) : null,
    anchor: a.anchor,
    at_time: a.anchor === 'at_time' ? a.at_time : '',
    must: a.must,
    amount: Math.min(AMOUNT_TOP, Math.max(1, Math.round(a.amount ?? 1))),
    // GOAL-REF: sent only when the draft knows it, so an older draft never clears a target.
    ...(a.target !== undefined ? { target: a.target ?? '' } : {}),
    // EXCUSED-2: sent only when the draft knows it (a sister's editor), so nothing else clears it.
    ...(a.excused !== undefined ? { excused: a.excused } : {}),
  };
}

/** OWN-IDS: a new goal's own id, given before it's first sent, so the same one sent again is never a second goal. */
export const withOwnId = (draft: GoalDraft): GoalDraft => (draft.id || draft.new_id ? draft : { ...draft, new_id: newId() });

export const goalFields = (spaceId: string, draft: Omit<GoalDraft, 'actions'>) => ({
  id: draft.id ?? '',
  ...(draft.new_id ? { new_id: draft.new_id } : {}),
  space_id: spaceId,
  month: draft.month,
  pillar: draft.pillar,
  title: draft.title.trim(),
  why: draft.why?.trim() ?? '',
  target_value: draft.target_value,
  target_unit: draft.target_unit.trim(),
});

export async function saveGoal(spaceId: string, draft: GoalDraft): Promise<string> {
  const payload = { ...goalFields(spaceId, draft), actions: draft.actions.map((a) => ({ id: a.id ?? '', ...actionFields(a) })) };
  const { data, error, status } = await supabase().rpc('save_goal', { p: payload });
  if (error) throw toGoalError(error, status);
  return data as string;
}

/** ADD-ACTION: new actions on a goal she has, any day, counting from the next. It can't change one she already has. */
export async function addGoalActions(goalId: string, actions: Action[]): Promise<void> {
  const { error, status } = await supabase().rpc('add_goal_actions', { p_goal: goalId, p_actions: actions.map(actionFields) });
  if (error) throw toGoalError(error, status);
}

export async function dropGoal(goalId: string): Promise<void> {
  const { error, status } = await supabase().rpc('drop_goal', { p_goal: goalId });
  if (error) throw toGoalError(error, status);
}

export type PlanDecision = 'keep' | 'change' | 'drop';

/** Keep/Change copy goals into the new month. Returns old id -> new id. */
export async function confirmMonthPlan(spaceId: string, month: string, decisions: Array<{ goal_id: string; decision: PlanDecision }>) {
  const { data, error, status } = await supabase().rpc('confirm_month_plan', {
    p_space: spaceId,
    p_month: month,
    p_decisions: decisions,
  });
  if (error) throw toGoalError(error, status);
  return (data ?? {}) as Record<string, string>;
}

/** What the form checks before saving (the database checks again). */
export function draftProblems(draft: GoalDraft): string[] {
  const problems: string[] = [];
  if (draft.title.trim().length < 3) problems.push('Say what you want to achieve.');
  if (!(draft.target_value > 0) || !draft.target_unit.trim()) problems.push('Give it a target you can count, like 150 prayers on time.');
  if (draft.target_value > TARGET_TOP) problems.push(`Target this month: up to ${withCommas(TARGET_TOP)}.`);
  if (!draft.actions.length) problems.push('Add at least one daily action.');
  return [...problems, ...actionProblems(draft.actions)];
}

export const amountOk = ({ amount = 1 }: Pick<Action, 'amount'>) => amount >= 1 && amount <= AMOUNT_TOP;

export function actionProblems(actions: Action[]): string[] {
  const problems: string[] = [];
  if (actions.some((a) => a.title.trim().length < 2)) problems.push('Every action needs a name.');
  if (actions.some((a) => a.schedule === 'days' && !(a.days ?? []).length)) problems.push('Pick the days for each "Choose days" action.');
  if (actions.some((a) => a.anchor === 'at_time' && !a.at_time)) problems.push('Pick a time for each "At a time" action.');
  if (actions.some((a) => !amountOk(a))) problems.push(`Each tick counts as: a whole number, up to ${withCommas(AMOUNT_TOP)}.`);
  return problems;
}
