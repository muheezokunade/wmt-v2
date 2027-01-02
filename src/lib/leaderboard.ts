import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { addDays, dayMonth } from './leaderboardDates';
import { isSupabaseConfigured, supabase } from './supabase';

/** LEADERBOARD: everything the page shows, and nothing else, comes from one function (20270222997635_leaderboard.sql). */
export type BoardView = 'today' | 'streak' | 'misses' | 'defaulters';
export type BoardScope = 'day' | 'week' | 'month';
/** The first day there are figures for. The function refuses any before it. */
export const BOARD_START = '2027-01-02';
export type BoardRow = {
  /** Not there: Defaulters, and percentages in steps of 10% (`steps`). */
  place?: number;
  /** Not there: they hide their name, and the reader isn't an admin. */
  name?: string;
  /** What members see in place of a hidden name: "Member A". Given afresh in each list. */
  letter?: string;
  /** They hide their name from members. Only an admin's lists say so, and the reader's own line. */
  hidden?: boolean;
  /** A percentage, days in a row, or missed days. Not there: Defaulters. */
  value?: number;
  me?: boolean;
};
type Dates = {
  today: string; day: string; from: string; to: string; standard: number;
  /** The reader is the group's owner or an admin: every name is here. */
  admin?: boolean;
  /** The percentages are in steps of 10%. */
  steps?: boolean;
};
/** Today while it's open: members get no names. Counts, the reader's own place, and dots with no names from 20 people up. */
export type OpenBoard = Dates & {
  open: true;
  counted: number;
  finished: number;
  started: number;
  /** Everyone's percentage so far, lowest first. Null under 20 people. */
  dots: number[] | null;
  /** Not there: the reader isn't counted today (a full pause, no actions). `place` isn't there at 0%. */
  me: { value: number; place?: number; next?: number; passes?: number } | null;
  /** For the owner and admins only. */
  rows: BoardRow[];
  total: number;
};
/** A day or days that have closed, or Streak, Misses and Defaulters: people, in the function's order. */
export type ClosedBoard = Dates & { open: false; total: number; rows: BoardRow[]; me: BoardRow | null };
export type Board = OpenBoard | ClosedBoard;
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
  if (view === 'defaulters' || view === 'streak') return 'Right now';
  if (scope === 'month') return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const named = day === today ? 'today' : day === addDays(today, -1) ? 'yesterday' : dayMonth(day);
  return scope === 'week' ? `The 7 days to ${named}` : named[0]!.toUpperCase() + named.slice(1);
}
