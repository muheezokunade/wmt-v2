import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { onTrack, type CardDay, type ShareCard, type WeekDay } from './shareCard';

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
 * A moved member's history counts; a brand-new member has none yet.
 */
export function useMyFirstDay(spaceId: string, userId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: firstDayKey(spaceId, userId ?? 'none'),
    enabled: enabled && Boolean(userId),
    staleTime: 60 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase().from('day_results').select('day')
        .eq('space_id', spaceId).eq('user_id', userId as string).order('day').limit(1).maybeSingle();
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

/**
 * CARD-02: the week for sharing. `days` are her results, for the seven circles. Days off aren't counted and aren't
 * crossed out: five good days and two of leave are "5 of 5". Without her results, only the figure is shown.
 */
export function weeklyStoryCard(story: WeeklyStory, days: CardDay[] = []): ShareCard {
  const first = date(story.week_start);
  const results = days.filter((d) => d.day >= story.week_start && d.day <= story.week_end);
  const week = Array.from({ length: 7 }, (_, i): WeekDay => {
    const on = new Date(first.getTime() + i * 86_400_000);
    const status = results.find((d) => d.day === on.toISOString().slice(0, 10))?.status;
    return { letter: 'SMTWTFS'[on.getUTCDay()]!, day: !status ? 'off' : onTrack(status) ? 'on' : status === 'missed' ? 'missed' : 'off' };
  });
  const good = week.filter((d) => d.day === 'on').length;
  const counted = week.filter((d) => d.day !== 'off').length;
  // Only when the circles say the same as the figure.
  const known = counted > 0 && good === story.days_on_track;
  const perfect = results.filter((d) => d.status === 'perfect').length;
  const noun = story.days_on_track === 1 ? 'day' : 'days';
  return {
    sky: 'dusk',
    label: `MY WEEK · ${storyWeek(story.week_start, story.week_end).toUpperCase()}`,
    value: String(story.days_on_track),
    ...(known
      ? { unit: `/${counted}`, line: `${noun} on track out of ${counted}.`, visual: { kind: 'week' as const, days: week } }
      : { line: `${noun} on track this week.` }),
    stats: [
      ...(known ? [{ value: String(perfect), label: perfect === 1 ? 'perfect day' : 'perfect days' }] : []),
      ...(story.family_average !== null ? [{ value: `${story.family_average}%`, label: 'family' }] : []),
      ...(story.average !== null ? [{ value: `${story.average}%`, label: 'my average' }] : []),
    ],
  };
}
