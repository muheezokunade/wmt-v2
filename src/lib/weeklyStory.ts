import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import type { CardDay, ShareCard } from './shareCard';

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

/** CARD-02: the week for sharing. `days` are her results, for the seven circles; a day off has none. */
export function weeklyStoryCard(story: WeeklyStory, days: CardDay[] = []): ShareCard {
  const first = date(story.week_start);
  const week = Array.from({ length: 7 }, (_, i) => {
    const on = new Date(first.getTime() + i * 86_400_000).toISOString().slice(0, 10);
    const status = days.find((d) => d.day === on)?.status;
    return { letter: 'SMTWTFS'[new Date(`${on}T12:00:00Z`).getUTCDay()]!, on: status === 'perfect' || status === 'met' };
  });
  const perfect = days.filter((d) => d.status === 'perfect' && d.day >= story.week_start && d.day <= story.week_end).length;
  return {
    sky: 'dusk',
    label: `MY WEEK · ${storyWeek(story.week_start, story.week_end).toUpperCase()}`,
    value: String(story.days_on_track),
    unit: '/7',
    line: `${story.days_on_track === 1 ? 'day' : 'days'} on track out of 7.`,
    // Only when the circles say the same as the figure.
    ...(week.filter((d) => d.on).length === story.days_on_track ? { visual: { kind: 'week' as const, days: week } } : {}),
    stats: [
      ...(days.length ? [{ value: String(perfect), label: perfect === 1 ? 'perfect day' : 'perfect days' }] : []),
      ...(story.family_average !== null ? [{ value: `${story.family_average}%`, label: 'family' }] : []),
      ...(story.average !== null ? [{ value: `${story.average}%`, label: 'my average' }] : []),
    ],
  };
}
