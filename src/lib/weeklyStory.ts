import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

export type WeeklyStory = {
  week_start: string;
  week_end: string;
  days_on_track: number;
  average: number | null;
  best_day: string | null;
  prayers_done: number;
  prayers_total: number;
  steps?: number;
  family_average: number | null;
  has_family: boolean;
  best_moment: string | null;
};

export function useWeeklyStory(spaceId: string, userId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['weekly-story', spaceId, userId],
    enabled: enabled && Boolean(userId),
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase().rpc('my_weekly_story', { p_space: spaceId });
      if (error) throw error;
      return data as WeeklyStory;
    },
  });
}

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

/** QA-1e: "Your week is ready" only after a full week as a member: her first closed day is on or before its Monday. */
export const hadFullWeek = (story: Pick<WeeklyStory, 'week_start'>, firstDay: string | null | undefined) =>
  Boolean(firstDay) && (firstDay as string) <= story.week_start;

const date = (day: string) => new Date(day + 'T12:00:00Z');
const dayNumber = new Intl.DateTimeFormat('en-GB', { day: 'numeric', timeZone: 'UTC' });
const dayAndMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const storyWeek = (first: string, last: string) =>
  `${(first.slice(0, 7) === last.slice(0, 7) ? dayNumber : dayAndMonth).format(date(first))} to ${dayAndMonth.format(date(last))}`;
export const weekday = (day: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(date(day));
