import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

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
};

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
  /** The actions that count from tomorrow (the current versions). */
  actions: Action[];
};

export type GoalDraft = Omit<Goal, 'id' | 'position' | 'dropped_from'> & { id?: string };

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

/** When saved changes start: tomorrow, or the 1st when planning a month ahead. */
export function changesStart(today: Date, month: string): Date {
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y ?? today.getFullYear(), (m ?? 1) - 1, 1);
  return first > tomorrow ? first : tomorrow;
}

// Labels ----------------------------------------------------------------------------------

function clock(time: string): string {
  const [h = 0, m = 0] = time.split(':').map(Number);
  const suffix = h >= 12 ? 'pm' : 'am';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')}${suffix}`;
}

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

type TaskRow = Action & { id: string; goal_id: string; effective_from: string; effective_to: string | null };

export const goalsKey = (spaceId: string, userId: string, month: string) => ['goals', spaceId, userId, month] as const;

/** The member's goals for a month, with the actions that count from tomorrow. */
export async function fetchGoals(spaceId: string, userId: string, month: string, tomorrow: string): Promise<Goal[]> {
  const db = supabase();
  const { data: goals, error } = await db
    .from('goals')
    .select('id, month, pillar, title, why, target_value, target_unit, position, dropped_from')
    .eq('space_id', spaceId)
    .eq('owner_id', userId)
    .eq('month', month)
    .is('dropped_from', null)
    .order('position');
  if (error) throw error;
  if (!goals?.length) return [];
  const { data: tasks, error: taskError } = await db
    .from('tasks')
    .select('id, goal_id, title, schedule, days, anchor, at_time, must, effective_from, effective_to')
    .in('goal_id', goals.map((g) => g.id))
    .or(`effective_to.is.null,effective_to.gte.${tomorrow}`)
    .order('created_at');
  if (taskError) throw taskError;
  return goals.map((g) => ({
    ...(g as Omit<Goal, 'actions'>),
    actions: ((tasks ?? []) as TaskRow[])
      .filter((t) => t.goal_id === g.id)
      .map((t) => ({ ...t, at_time: t.at_time ? t.at_time.slice(0, 5) : null })),
  }));
}

export function useGoals(spaceId: string | null, userId: string | null, month: string, tomorrow: string) {
  return useQuery({
    queryKey: goalsKey(spaceId ?? '', userId ?? '', month),
    enabled: Boolean(spaceId && userId),
    queryFn: () => fetchGoals(spaceId as string, userId as string, month, tomorrow),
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

export type GoalFailure = 'needs_an_action' | 'month_closed' | 'goal_not_found' | 'not_a_member' | 'invalid' | 'network';

export class GoalError extends Error {
  readonly reason: GoalFailure;
  constructor(reason: GoalFailure) {
    super(reason);
    this.reason = reason;
    this.name = 'GoalError';
  }
}

function toGoalError(error: { message: string; code?: string }, status: number): GoalError {
  const known = (['needs_an_action', 'month_closed', 'goal_not_found', 'not_a_member'] as const).find((r) => error.message.includes(r));
  if (known) return new GoalError(known);
  if (status === 0) return new GoalError('network');
  return new GoalError('invalid');
}

export async function saveGoal(spaceId: string, draft: GoalDraft): Promise<string> {
  const payload = {
    id: draft.id ?? '',
    space_id: spaceId,
    month: draft.month,
    pillar: draft.pillar,
    title: draft.title.trim(),
    why: draft.why?.trim() ?? '',
    target_value: draft.target_value,
    target_unit: draft.target_unit.trim(),
    actions: draft.actions.map((a) => ({
      id: a.id ?? '',
      title: a.title.trim(),
      schedule: a.schedule,
      days: a.schedule === 'days' ? (a.days ?? []) : null,
      anchor: a.anchor,
      at_time: a.anchor === 'at_time' ? a.at_time : '',
      must: a.must,
    })),
  };
  const { data, error, status } = await supabase().rpc('save_goal', { p: payload });
  if (error) throw toGoalError(error, status);
  return data as string;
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
  if (!draft.actions.length) problems.push('Add at least one daily action.');
  if (draft.actions.some((a) => a.title.trim().length < 2)) problems.push('Every action needs a name.');
  if (draft.actions.some((a) => a.schedule === 'days' && !(a.days ?? []).length)) problems.push('Pick the days for each "Choose days" action.');
  if (draft.actions.some((a) => a.anchor === 'at_time' && !a.at_time)) problems.push('Pick a time for each "At a time" action.');
  return problems;
}
