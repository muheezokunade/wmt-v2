import { initials } from './families';
import type { CardPerson } from './cardCanvas';
import type { CardDay } from './shareCard';
import { supabase } from './supabase';

/** CARD-02: the member's own results behind a share card. If they can't be read, the card is made without them. */
export async function myDays(spaceId: string, userId: string | null, from: string, to: string): Promise<CardDay[]> {
  if (!userId) return [];
  try {
    const { data, error } = await supabase().from('day_results').select('day, status')
      .eq('space_id', spaceId).eq('user_id', userId).gte('day', from).lte('day', to).order('day', { ascending: false }).limit(1000);
    return error ? [] : ((data ?? []) as CardDay[]);
  } catch { return []; }
}

/** Days since her first tracked day, that day included: 0 when it isn't known. */
export async function daysWithWmt(spaceId: string, userId: string | null, today: string): Promise<number> {
  if (!userId) return 0;
  try {
    const { data, error } = await supabase().from('day_results').select('day').eq('space_id', spaceId).eq('user_id', userId).order('day').limit(1);
    const first = (data as { day: string }[] | null)?.[0]?.day;
    return error || !first ? 0 : Math.max(0, daysBetween(first, today) + 1);
  } catch { return 0; }
}

const at = (day: string) => Date.parse(`${day}T12:00:00Z`);
export const daysBetween = (from: string, to: string) => Math.round((at(to) - at(from)) / 86_400_000);
export const addDays = (day: string, n: number) => new Date(at(day) + n * 86_400_000).toISOString().slice(0, 10);
export const lastOfMonth = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);

/** The name pill: what she calls herself, her family and her belt. */
export function cardPerson(name: string | null | undefined, family: string | null | undefined, belt: string | null | undefined): CardPerson | null {
  const clean = (name ?? '').trim();
  if (!clean) return null;
  const meta = [family, belt && `${belt} belt`].filter(Boolean).join(' · ');
  return { name: clean, initials: initials(clean), ...(meta ? { meta } : {}) };
}

export const STREAK_MILESTONES = [7, 30, 100, 365];
