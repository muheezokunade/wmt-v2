import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

/** NEWCOMERS: the signed-in member's first counted day (my_first_day), for Welcome and the family page. Null when their
 *  days already count, or on a database before 890000 (no such function). */
export function useFirstCountedDay(spaceId: string, userId: string | null | undefined) {
  return useQuery({
    queryKey: ['first-counted-day', spaceId, userId ?? 'none'],
    enabled: Boolean(userId),
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase().rpc('my_first_day', { p_space: spaceId });
      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') return null;
        throw error;
      }
      return (data as string | null) ?? null;
    },
  });
}
