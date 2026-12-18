import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import type { Pillar } from './goals';

/**
 * G-WR: the weekly goals review (Claude 5's plan, 17 Dec; Muheez: a weekly aim, 25 XP, and the
 * month review counts them). Switched off per Space (`space_settings.weekly_review`) until Muheez
 * turns it on; then it opens on Sunday and stays open until Monday's lock.
 */
export type WeekGoal = {
  id: string;
  title: string;
  pillar: Pillar;
  planned: number;
  done: number;
  /** null when nothing was planned this week. */
  pct: number | null;
  /** The aim (days) set for this week in last week's review. */
  aim: number | null;
  /** The aim (days) set for next week in this week's review. */
  next_aim: number | null;
};
export type WeeklyReview =
  | { enabled: false }
  | {
      enabled: true;
      open: boolean;
      /** The Monday of the week shown. */
      week: string;
      /** The Sunday it opens. */
      opens_on: string;
      closes_at: string;
      goals: WeekGoal[];
      review: { aims: { goal_id: string; days: number }[]; reflection: string | null; saved_at: string } | null;
    };

export const weeklyReviewKey = (spaceId: string, userId: string) => ['weekly-review', spaceId, userId] as const;

export function useWeeklyReview(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: weeklyReviewKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase().rpc('weekly_review', { p_space: spaceId });
      if (error) throw error;
      return data as WeeklyReview;
    },
  });
}

/** Saves the week's review: next week's aims and one reflection. Returns the XP it gave (25, or 0 when edited). */
export async function saveWeeklyReview(spaceId: string, week: string, aims: { goal_id: string; days: number }[], reflection: string): Promise<number> {
  const { data, error } = await supabase().rpc('save_weekly_review', { p_space: spaceId, p_week: week, p_aims: aims, p_reflection: reflection });
  if (error) throw error;
  return Number(data ?? 0);
}

const day = (iso: string) => new Date(`${iso}T12:00:00Z`);
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(day(iso));

/** "Mon 8 – Sun 14 March", or "Mon 29 March – Sun 4 April" across two months. */
export function weekLabel(monday: string): string {
  const sunday = new Date(day(monday).getTime() + 6 * 86_400_000).toISOString().slice(0, 10);
  const sameMonth = monday.slice(0, 7) === sunday.slice(0, 7);
  return sameMonth
    ? `Mon ${fmt(monday, { day: 'numeric' })} – Sun ${fmt(sunday, { day: 'numeric', month: 'long' })}`
    : `Mon ${fmt(monday, { day: 'numeric', month: 'long' })} – Sun ${fmt(sunday, { day: 'numeric', month: 'long' })}`;
}

/** "5 of 6 days · 83%", or "Nothing planned this week". */
export function weekLine(g: Pick<WeekGoal, 'planned' | 'done' | 'pct'>): string {
  if (!g.planned) return 'Nothing planned this week';
  return `${g.done} of ${g.planned} day${g.planned === 1 ? '' : 's'} · ${g.pct ?? 0}%`;
}

/** How last week's aim went: "Aim was 4 days: done" or "Aim was 4 days: 3 so far". */
export function aimLine(g: Pick<WeekGoal, 'aim' | 'done'>): string | null {
  if (!g.aim) return null;
  return `Aim was ${g.aim} day${g.aim === 1 ? '' : 's'}: ${g.done >= g.aim ? 'done' : `${g.done} done`}`;
}
