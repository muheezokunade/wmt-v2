/**
 * GOAL-SIM 2: a member's reading from the page tracker, with a pace that days that didn't count can't slow (Reviewer,
 * 30 Dec). Every reason a day didn't count is taken together here, and only the pace leaves this file.
 */
import { everyRow } from './everyRow';
import { supabase } from './supabase';
import { trackerPace } from './simulator/pace';
import { paceFromDay, yearFrom, type Tracker } from './simulator/lines';

/** Null where they've logged no reading, or the group doesn't have the Qur'an pages. */
export async function readTracker(space: string, user: string, today: string): Promise<Tracker | null> {
  const db = supabase();
  const back = paceFromDay(today);
  const year = yearFrom(today);
  const from = year < back ? year : back;
  const [read, first, profile, out, excused, asides] = await Promise.all([
    everyRow<{ day: string; pages: number }>((a, b) => db.from('quran_reading_days').select('day, pages').eq('space_id', space).eq('user_id', user).gte('day', from).lte('day', today).order('day').range(a, b)),
    db.from('quran_reading_days').select('day').eq('space_id', space).eq('user_id', user).order('day', { ascending: true }).limit(1),
    db.from('quran_profiles').select('reader_action_series').eq('space_id', space).eq('user_id', user).maybeSingle(),
    db.from('day_results').select('day').eq('space_id', space).eq('user_id', user).gte('day', back).lte('day', today).in('status', ['leave', 'free', 'pardoned', 'paused']),
    db.from('excused_periods').select('starts_on, ends_on, ended_early_on').eq('user_id', user).gte('ends_on', back),
    db.from('pause_requests').select('series_ids, effective_from, end_day').eq('space_id', space).eq('user_id', user).eq('status', 'approved').eq('all_actions', false).gte('end_day', back),
  ]);
  for (const r of [first, profile, out, excused, asides]) if (r.error) throw new Error(r.error.message);
  const firstDay = (first.data?.[0] as { day: string } | undefined)?.day ?? null;
  if (!firstDay || firstDay > today) return null;
  const linked = (profile.data as { reader_action_series: string | null } | null)?.reader_action_series ?? null;
  const days = new Set(((out.data ?? []) as Array<{ day: string }>).map((d) => d.day));
  const away = (excused.data ?? []) as Array<{ starts_on: string; ends_on: string; ended_early_on: string | null }>;
  const some = ((asides.data ?? []) as Array<{ series_ids: string[]; effective_from: string; end_day: string }>).filter((a) => linked !== null && a.series_ids.includes(linked));
  const leftOut = (day: string) => days.has(day) || away.some((e) => day >= e.starts_on && day < (e.ended_early_on ?? e.ends_on)) || some.some((a) => day >= a.effective_from && day <= a.end_day);
  return { recorded: read.reduce((n, r) => (r.day >= year ? n + r.pages : n), 0), perDay: trackerPace(read, firstDay, today, leftOut), linked };
}
