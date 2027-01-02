import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import type { Pillar } from './goals';

/** G-13: the month recap and review (07 C7, C14; DEC-11). */
export type RecapGoal = { id: string; title: string; pillar: Pillar; target: number; unit: string; progress: number; pct: number; hit: boolean };
export type MonthRecap = {
  month: string;
  ready: boolean;
  days_on_track: number;
  days_counted: number;
  perfect_days: number;
  goals: RecapGoal[];
  review: { worked: string | null; fell_short: string | null; change: string | null; saved_at: string } | null;
  /** G-WR: the weekly reviews of the weeks that ended this month; null while the Space has them off. */
  weekly?: { done: number; of: number; answers: { week: string; reflection: string }[] } | null;
};

/** TEN-DAYS: too few days counted to look back on, or to call a goal missed: someone who joined on 30 December, or was away. */
export const tooFewDays = (r: MonthRecap) => r.days_counted < 4;
/**
 * FIRST-MONTH (Reviewer, #830 24 Dec): someone whose first counted day was after the 25th had six days of that month at
 * most, and its targets are for the whole of it (60 pages, 30 walks), so five perfect days would read "Missed". For that
 * first month only: no review, no card for it on Today, and no "month gone" bar on Goals. `firstDay` is their first counted
 * day (useMyFirstDay); before any day of theirs has closed it's still to come, so their `today` stands in for it.
 */
export function lateFirstMonth(month: string, firstDay: string | null, today: string): boolean {
  const first = firstDay ?? today;
  return first.slice(0, 7) === month.slice(0, 7) && Number(first.slice(8, 10)) > 25;
}
/** "1 day", "2 days" (M-36). */
export const count = (n: number, one: string) => `${n.toLocaleString('en-GB')} ${one}${n === 1 ? '' : 's'}`;
/** What "on track" and "perfect" mean, without a percentage: each Space sets its own, and whether a missed MUST fails the day. */
export const onTrackOnly = (mustRule = true, apart = false, excused = false, compulsory = true) => apart
  ? !compulsory ? `On track: enough of your own actions${mustRule ? ', and every MUST done' : ''}.`   // SOLAH-WORDS
  : `On track: all five prayers${excused ? ' (none on excused days)' : ''}, enough of your own actions${mustRule ? ', and every MUST done' : ''}.`
  : `On track: you did enough of your actions that day${mustRule ? ', and every MUST' : ''}.`;
/** SAYS-OTHERWISE 4 (Reviewer, c697): from the start date the prayers are in it. `excused`: a sister, whose perfect days on
 * excused days had no prayer due, so "Perfect" can't say five prayers were done. */
export const onTrackMeans = (mustRule = true, apart = false, excused = false, compulsory = true) =>
  `${onTrackOnly(mustRule, apart, excused, compulsory)} ${!apart ? 'Perfect: you did them all.' : excused ? 'Perfect: everything due that day.' : !compulsory ? 'Perfect: every action done.' : 'Perfect: all five prayers and every action.'}`;
/** SAYS-OTHERWISE 5: true for everyone, excused days too. */
export const perfectMeans = (apart = false) => (apart ? 'Perfect: everything due that day.' : 'Perfect: you did all of your actions that day.');

export const monthRecapKey = (spaceId: string, userId: string, month: string) => ['month-recap', spaceId, userId, month] as const;

export function useMonthRecap(spaceId: string, userId: string | null, month: string | null) {
  return useQuery({
    queryKey: monthRecapKey(spaceId, userId ?? 'none', month ?? 'none'),
    enabled: Boolean(userId && month),
    queryFn: async () => {
      const { data, error } = await supabase().rpc('month_recap', { p_space: spaceId, p_month: month });
      if (error) throw error;
      return data as MonthRecap;
    },
  });
}

/** Saves the three answers; true when on time (the month-review XP). */
export async function saveMonthReview(spaceId: string, month: string, a: { worked: string; fellShort: string; change: string }): Promise<boolean> {
  const { data, error } = await supabase().rpc('save_month_review', {
    p_space: spaceId, p_month: month, p_worked: a.worked, p_fell_short: a.fellShort, p_change: a.change,
  });
  if (error) throw error;
  return Boolean(data);
}

export const monthLabel = (month: string) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month.slice(0, 7)}-01T12:00:00Z`));

/** The month whose review is open on this day: the last 3 days of a month, or the first 3 of the next. */
export function reviewMonthFor(day: string): string | null {
  const d = new Date(`${day}T12:00:00Z`);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  if (d.getUTCDate() >= last - 2) return `${day.slice(0, 7)}-01`;
  if (d.getUTCDate() <= 3) {
    const prev = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
    return prev.toISOString().slice(0, 10);
  }
  return null;
}

/**
 * A month review address as the first of its month ("2026-11-01"), from "2026-11", "2026-11-01" or
 * any day in it; null when it isn't a real month (Reviewer, 12 Dec: a short link said "Check your
 * connection" because the database was asked for the date "2026-11").
 */
export function monthFromParam(param: string): string | null {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(param.trim());
  if (!m) return null;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  if (m[3]) {
    const d = new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.getUTCDate() !== Number(m[3])) return null;
  }
  return `${m[1]}-${m[2]}-01`;
}

// FIRST-MONTH: here rather than in weeklyStory.ts, so Today's first download gains no file for it.
export const firstDayKey = (spaceId: string, userId: string) => ['my-first-day', spaceId, userId] as const;

/**
 * QA-1e: her earliest closed day in this Space (her own day_results, through RLS), or null before her first.
 * A moved member's history counts; a brand-new member has none yet. TEN-DAYS: nor do the days before someone's Day 1,
 * which close with nothing to do.
 */
export function useMyFirstDay(spaceId: string, userId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: firstDayKey(spaceId, userId ?? 'none'),
    enabled: enabled && Boolean(userId),
    staleTime: 60 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase().from('day_results').select('day')
        .eq('space_id', spaceId).eq('user_id', userId as string).neq('status', 'no_tasks').order('day').limit(1).maybeSingle();
      if (error) throw error;
      return (data as { day: string } | null)?.day ?? null;
    },
  });
}
