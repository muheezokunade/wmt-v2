import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { addDays, dayMonth } from './leaderboardDates';
import { isSupabaseConfigured, supabase } from './supabase';

/** LEADERBOARD: everything the page shows, and nothing else, comes from one function (20270222710000_leaderboard.sql). */
export type BoardView = 'today' | 'streak' | 'misses' | 'defaulters';
export type BoardScope = 'day' | 'week' | 'month';
export type BoardRow = {
  place?: number;
  /** Not there: they've hidden their name. */
  name?: string;
  /** A percentage, days in a row, or missed days. Not there: no number that day, whatever the reason. */
  value?: number;
  /** HH:MM on their own clock, once every action is done (a single day only). */
  finished?: string;
  me?: boolean;
};
export type Board = { today: string; day: string; from: string; to: string; standard: number; total: number; any: boolean; rows: BoardRow[]; me: BoardRow | null };
export type BoardAsk = { view: BoardView; scope: BoardScope; /** Not there: today. */ day?: string | undefined };

export const PAGE = 50;
export const boardKey = (spaceId: string, { view, scope, day }: BoardAsk, limit = PAGE) => ['leaderboard', spaceId, view, scope, day ?? 'today', limit] as const;

export function useLeaderboard(spaceId: string, ask: BoardAsk, limit: number) {
  return useQuery({
    queryKey: boardKey(spaceId, ask, limit),
    enabled: isSupabaseConfigured,
    staleTime: 60_000,
    // "Show more" adds to the list on the screen; another tab or day starts from an empty one.
    placeholderData: (before, query) => (query && query.queryKey.slice(0, 5).join() === boardKey(spaceId, ask).slice(0, 5).join() ? keepPreviousData(before) : undefined),
    queryFn: async (): Promise<Board> => {
      const { data, error } = await supabase().rpc('leaderboard', { p_space: spaceId, p_view: ask.view, p_scope: ask.scope, p_day: ask.day ?? null, p_limit: limit });
      if (error) throw error;
      return data as Board;
    },
  });
}

/** What the page is showing, in words: "Today", "Tue 22 Dec", "Week ending Tue 22 Dec", "December 2026". */
export function boardDates({ view, scope }: BoardAsk, day: string, today: string): string {
  if (view === 'defaulters') return 'Right now';
  if (scope === 'month' && view !== 'streak') return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const named = day === today ? 'today' : day === addDays(today, -1) ? 'yesterday' : dayMonth(day);
  return scope === 'week' && view !== 'streak' ? `The 7 days to ${named}` : named[0]!.toUpperCase() + named.slice(1);
}
