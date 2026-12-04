import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

/** G-13 (part 2): the year Wrapped. */
export type Wrapped = {
  year: number;
  days_on_track: number;
  days_counted: number;
  perfect_days: number;
  best_streak: number;
  xp: number;
  belts: string[];
  goals_set: number;
  goals_hit: number;
};

export function useWrapped(spaceId: string, userId: string | null, year: number) {
  return useQuery({
    queryKey: ['wrapped', spaceId, userId, year],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase().rpc('wrapped', { p_space: spaceId, p_year: year });
      if (error) throw error;
      return data as Wrapped;
    },
  });
}
