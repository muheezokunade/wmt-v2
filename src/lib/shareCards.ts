import { useQuery } from '@tanstack/react-query';
import type { Pillar } from './goals';
import { notLoaded } from './loaded';
import { isSupabaseConfigured, supabase } from './supabase';

/** CARD-02: what the new share cards may show this member (my_share_cards), behind the `more_share_cards` flag. */
export type MyShareCards = {
  on: boolean;
  worship_hidden: boolean;
  khatm?: { finished_on: string; days: number | null } | null;
  family?: { name: string; from: string; to: string; target: number; pct: number; people: number; names: string[] | null } | null;
  giving?: { month: string; total_kobo: string; givers: number } | null;
  /** It couldn't be read, so "off" is not known to be true. */
  failed?: boolean;
  /** Not known yet. */
  loading?: boolean;
};
const OFF: MyShareCards = { on: false, worship_hidden: false };

export const shareCardsKey = (spaceId: string, userId: string | null) => ['share-cards', spaceId, userId] as const;
/** Never an error on a screen: when it can't be read, the cards just aren't offered. */
export function useMyShareCards(spaceId: string, userId: string | null | undefined): MyShareCards {
  const query = useQuery({
    queryKey: shareCardsKey(spaceId, userId ?? null),
    enabled: Boolean(userId) && isSupabaseConfigured,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async (): Promise<MyShareCards> => {
      const { data, error } = await supabase().rpc('my_share_cards', { p_space: spaceId });
      return error || !data ? { ...OFF, failed: Boolean(error) } : (data as MyShareCards);
    },
  });
  return query.data ?? (notLoaded(query) ? { ...OFF, failed: true } : query.isLoading ? { ...OFF, loading: true } : OFF);
}

export async function setWorshipCardsHidden(userId: string, hidden: boolean): Promise<void> {
  const { error } = await supabase().from('profiles').update({ worship_cards_hidden: hidden }).eq('id', userId);
  if (error) throw error;
}

// Goals for the year ----------------------------------------------------------------------------------

export type YearGoal = { title: string; pillar: Pillar };
export const MAX_YEAR_GOALS = 5;
export const yearGoalsKey = (spaceId: string, userId: string | null, year: number) => ['year-goals', spaceId, userId, year] as const;

/** The year to plan: next year from 1 December (Goal-Setting Night is at the end of it), else this one. */
export const planningYear = (today: Date): number => today.getFullYear() + (today.getMonth() === 11 ? 1 : 0);

export function useYearGoals(spaceId: string, userId: string | null, year: number, enabled: boolean) {
  return useQuery({
    queryKey: yearGoalsKey(spaceId, userId, year),
    enabled: enabled && Boolean(userId) && isSupabaseConfigured,
    queryFn: async (): Promise<YearGoal[]> => {
      const { data, error } = await supabase().from('year_goals').select('title, pillar').eq('space_id', spaceId).eq('year', year).order('position');
      if (error) throw error;
      return (data ?? []) as YearGoal[];
    },
  });
}
export async function saveYearGoals(spaceId: string, year: number, goals: YearGoal[]): Promise<void> {
  const { error } = await supabase().rpc('save_year_goals', { p_space: spaceId, p_year: year, p_goals: goals });
  if (error) throw error;
}

/**
 * Whether a goal is about prayer. Muheez: no prayer stats anywhere on any card, so "150 of 150 prayers on time" isn't
 * offered as one, whichever pillar it's under.
 */
export const aboutPrayer = (goal: { title: string; target_unit?: string }): boolean =>
  /\b(pray|prayers?|praying|prayed|sala[ht]|solat|salaah|namaz|fajr|subh|zuhr|dhuhr|asr|maghrib|isha|tahajj?ud|qiyam|witr|duha|tara(weeh|wih)|jumu['’]?ah|rak['’]?ah?s?|rakats?)\b/i
    .test(`${goal.title} ${goal.target_unit ?? ''}`);
