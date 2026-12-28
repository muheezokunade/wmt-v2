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
  /** STORY-APART (997560): how many days the story tells, on track or not; its average leaves some out from the start date. */
  days_tracked?: number;
  /** From the prayers' start date: the story's days are closed days only (Sunday to Saturday), and the prayers aren't actions. */
  prayers_apart?: boolean;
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

export { firstDayKey, useMyFirstDay } from './monthReview';

/** QA-1e: "Your week is ready" only after a full week as a member: her first closed day is on or before its Monday. */
export const hadFullWeek = (story: Pick<WeeklyStory, 'week_start'>, firstDay: string | null | undefined) =>
  Boolean(firstDay) && (firstDay as string) <= story.week_start;

const date = (day: string) => new Date(day + 'T12:00:00Z');
const dayNumber = new Intl.DateTimeFormat('en-GB', { day: 'numeric', timeZone: 'UTC' });
const dayAndMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const storyWeek = (first: string, last: string) =>
  `${(first.slice(0, 7) === last.slice(0, 7) ? dayNumber : dayAndMonth).format(date(first))} to ${dayAndMonth.format(date(last))}`;
/** The story's days, first to last: seven, or six the first week from the prayers' start date (Monday to Saturday). */
export const storyDays = (first: string, last: string) => {
  const n = Math.max(1, Math.round((Date.parse(`${last}T12:00:00Z`) - Date.parse(`${first}T12:00:00Z`)) / 86_400_000) + 1);
  return Array.from({ length: n }, (_, i) => new Date(Date.parse(`${first}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));
};
export const weekday = (day: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(date(day));
