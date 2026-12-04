import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import type { ShareCard } from './shareCard';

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

const date = (day: string) => new Date(day + 'T12:00:00Z');
const dayNumber = new Intl.DateTimeFormat('en-GB', { day: 'numeric', timeZone: 'UTC' });
const dayAndMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const storyWeek = (first: string, last: string) =>
  `${(first.slice(0, 7) === last.slice(0, 7) ? dayNumber : dayAndMonth).format(date(first))} to ${dayAndMonth.format(date(last))}`;
export const weekday = (day: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(date(day));

export function weeklyStoryCard(story: WeeklyStory): ShareCard {
  const range = storyWeek(story.week_start, story.week_end);
  return {
    label: 'MY WEEK',
    value: String(story.days_on_track),
    unit: 'of 7 days',
    line: 'My week, honestly.',
    sub: story.average === null ? range : `${range} · ${story.average}% average`,
  };
}
