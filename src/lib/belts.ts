import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

/** Belts by total XP (07 C10, DEC-13). */
export const BELTS = [
  { name: 'White', xp: 0, color: 'var(--belt-white)' },
  { name: 'Yellow', xp: 1000, color: 'var(--belt-yellow)' },
  { name: 'Green', xp: 4000, color: 'var(--belt-green)' },
  { name: 'Blue', xp: 9000, color: 'var(--belt-blue)' },
  { name: 'Brown', xp: 18000, color: 'var(--belt-brown)' },
  { name: 'Black', xp: 36000, color: 'var(--belt-black)' },
] as const;

export type Belt = (typeof BELTS)[number];

/** The belt for a total XP, and the next one (undefined at Black). */
export function beltFor(xp: number): { belt: Belt; index: number; next: Belt | undefined } {
  const index = BELTS.reduce((i, b, n) => (xp >= b.xp ? n : i), 0);
  return { belt: BELTS[index] ?? BELTS[0], index, next: BELTS[index + 1] };
}

// G-04: the member's reached belt (never lower) and a promotion not yet celebrated. ---------------


export type BeltKey = 'white' | 'yellow' | 'green' | 'blue' | 'brown' | 'black';
export type MyBelt = { belt: BeltKey; unseen: { belt: BeltKey; reached_at: string } | null };

export const myBeltKey = (spaceId: string, userId: string) => ['my-belt', spaceId, userId] as const;

export function useMyBelt(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: myBeltKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId),
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase().rpc('my_belt', { p_space: spaceId });
      if (error) throw error;
      return data as MyBelt;
    },
  });
}

export async function markBeltSeen(spaceId: string, belt: BeltKey): Promise<void> {
  const { error } = await supabase().rpc('mark_belt_seen', { p_space: spaceId, p_belt: belt });
  if (error) throw error;
}

/**
 * The belt to show: the one reached (never lower), once it has loaded; until then, the one XP says.
 * Dec-45: a member moved from the old app may have more XP than their belt until their first XP in
 * v2, so the reached belt is the truth, not the XP.
 */
export function shownBelt(xp: number, reached: BeltKey | undefined): Belt {
  if (!reached) return beltFor(xp).belt;
  return BELTS.find((b) => b.name.toLowerCase() === reached) ?? BELTS[0];
}

export const beltByKey = (key: BeltKey): Belt => BELTS.find((b) => b.name.toLowerCase() === key) ?? BELTS[0];
