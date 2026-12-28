import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { fromBuddyRow, type Buddy } from './buddy';
import type { BuddyRow } from './today';

// Its own file (#908's size, 27 Dec): Today reads its buddy from my_day, so it never loads this.
/** SOLO: "my buddy" for screens that don't read my_day (You, Community, the family page and strip, Welcome), and whether
 *  she's solo. The same database function as my_day's `buddy`, so they always agree. */
export type MyBuddy = { solo: boolean; buddy: Buddy | null };
export const myBuddyKey = (spaceId: string, userId: string) => ['my-buddy', spaceId, userId] as const;
export function useMyBuddy(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: myBuddyKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId),
    staleTime: 60_000,
    queryFn: async (): Promise<MyBuddy> => {
      const { data, error } = await supabase().rpc('my_buddy', { p_space: spaceId });
      if (error) throw error;
      const row = data as { solo?: boolean; buddy?: BuddyRow | null } | null;
      return { solo: Boolean(row?.solo), buddy: fromBuddyRow(row?.buddy) };
    },
  });
}

