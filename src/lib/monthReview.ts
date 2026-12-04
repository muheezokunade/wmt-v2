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
};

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
