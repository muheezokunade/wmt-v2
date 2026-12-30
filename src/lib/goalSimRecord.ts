/**
 * GOAL-SIM 2: what the simulator needs of a member's own record, read once when it's opened and never again while they
 * move a control. Every table is one they can already read for themselves (RLS: their own rows). Read-only.
 *
 * PRIVATE: a day can be left out for many reasons (a pause, a day off, an excused day, a day the app was closed to them).
 * They're all taken out here in one step, and only the lines leave this file: never a day, a count of days or a reason. So
 * nothing kept in memory, shown, downloaded or stored later can say why a pace is what it is.
 */
import { useQuery } from '@tanstack/react-query';
import { everyRow } from './everyRow';
import { fetchGoals } from './goals';
import { supabase } from './supabase';
import type { SimSpan } from './simulator/core';
import { linesFrom, paceFromDay, yearFrom, type SimLines, type SimRecords } from './simulator/lines';
import type { ActionVersion } from './simulator/pace';
import { readTracker } from './quranPace';

type TaskVersion = { id: string; series_id: string; schedule: 'daily' | 'weekdays' | 'days'; days: number[] | null; amount: number; effective_from: string; effective_to: string | null };
type Excused = { starts_on: string; ends_on: string; ended_early_on: string | null };
type Aside = { series_ids: string[]; effective_from: string; end_day: string };

const inside = (day: string, from: string, to: string) => day >= from && day <= to;

const monthOf = (day: string) => `${day.slice(0, 7)}-01`;

/** `today` is the day it's worked out on: the member's today, or a past month's last day with that `month` (its review). */
export async function goalSimLines(space: string, user: string, today: string, month: string = monthOf(today)): Promise<SimLines> {
  const db = supabase();
  const year = yearFrom(today);
  const back = paceFromDay(today);
  const from = year < back ? year : back;
  const rows = <T>(what: { data: unknown; error: { message: string } | null }) => {
    if (what.error) throw new Error(what.error.message);
    return (what.data ?? []) as T[];
  };
  const [goals, versions, ticked, closed, marked, excused, pauses, asides, leave, free, tracker] = await Promise.all([
    fetchGoals(space, user, month),
    everyRow<TaskVersion>((a, b) => db.from('tasks').select('id, series_id, schedule, days, amount, effective_from, effective_to')
      .eq('space_id', space).eq('owner_id', user).is('builtin', null).eq('one_off', false).or(`effective_to.is.null,effective_to.gte.${from}`).order('id').range(a, b)),
    everyRow<{ task_id: string; day: string }>((a, b) => db.from('task_days').select('task_id, day')
      .eq('space_id', space).eq('owner_id', user).eq('done', true).gte('day', from).lte('day', today).order('day').order('task_id').range(a, b)),
    // Only the days that count: a pause, leave, a free or pardoned day and a day with nothing due have another status.
    db.from('day_results').select('day').eq('space_id', space).eq('user_id', user).gte('day', back).lt('day', today).eq('blocked', false).in('status', ['perfect', 'met', 'missed']),
    db.rpc('my_excused_actions'),
    db.from('excused_periods').select('starts_on, ends_on, ended_early_on').eq('user_id', user).gte('ends_on', back),
    db.from('pauses').select('start_day, end_day').eq('space_id', space).eq('user_id', user).is('cancelled_at', null).gte('end_day', today),
    db.from('pause_requests').select('series_ids, effective_from, end_day').eq('space_id', space).eq('user_id', user).eq('status', 'approved').eq('all_actions', false).gte('end_day', back),
    db.from('leave_days').select('day').eq('space_id', space).eq('user_id', user).eq('status', 'booked').gte('day', today),
    db.from('free_days').select('day').eq('space_id', space).gte('day', today),
    readTracker(space, user, today),
  ]);

  const tasks = new Map(versions.map((t) => [t.id, t]));
  const setAside = new Set(rows<string | { my_excused_actions: string }>(marked).map((m) => tasks.get(typeof m === 'string' ? m : m.my_excused_actions)?.series_id));
  const away = rows<Excused>(excused);
  const some = rows<Aside>(asides);
  const offFor: Record<string, SimSpan[]> = {};
  for (const a of some) if (a.end_day > today) for (const id of a.series_ids) (offFor[id] ??= []).push({ from: a.effective_from, to: a.end_day });
  const records: SimRecords = {
    versions: versions.map((t): ActionVersion => ({
      series: t.series_id, amount: t.amount, from: t.effective_from, to: t.effective_to,
      schedule: t.schedule === 'days' ? { kind: 'days', days: t.days ?? [] } : { kind: t.schedule },
    })),
    ticks: ticked.flatMap((t) => { const task = tasks.get(t.task_id); return task ? [{ series: task.series_id, day: t.day, amount: task.amount }] : []; }),
    days: rows<{ day: string }>(closed).map((d) => d.day),
    counts: (series, day) => !some.some((a) => a.series_ids.includes(series) && inside(day, a.effective_from, a.end_day))
      && !(setAside.has(series) && away.some((e) => day >= e.starts_on && day < (e.ended_early_on ?? e.ends_on))),
    // The days ahead leave out only what's booked. An excused day still to come isn't taken off: a number smaller than the
    // plan explains would be a hint.
    off: [
      ...rows<{ start_day: string; end_day: string }>(pauses).map((p) => ({ from: p.start_day, to: p.end_day })),
      ...[...rows<{ day: string }>(leave), ...rows<{ day: string }>(free)].map(({ day }) => ({ from: day, to: day })),
    ],
    offFor,
  };
  return linesFrom(goals, records, today, year, tracker);
}

export const goalSimKey = (space: string, user: string, today: string, month: string = monthOf(today)) => ['goal-sim-lines', space, user, today, month] as const;

/** `wanted` is false while the switch is off: then nothing is read. */
export function useGoalSimLines(space: string, user: string | null, today: string, wanted: boolean, month: string = monthOf(today)) {
  return useQuery({
    queryKey: goalSimKey(space, user ?? 'none', today, month),
    enabled: wanted && Boolean(user),
    queryFn: () => goalSimLines(space, user!, today, month),
    staleTime: 5 * 60_000,
    retry: 1,
  });
}
