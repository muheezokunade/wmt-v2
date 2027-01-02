import { useQuery } from '@tanstack/react-query';
import { adhkaarOnThisPhone, adhkaarOpen } from './adhkaarOpen';
import type { MySpace } from './spaces';
import { supabase } from './supabase';

/**
 * ADHKAAR-PEOPLE (Muheez, 2 Jan 2027): besides the owner, the people he named to check the texts. Whether they're shown it:
 * null while it's being asked for the first time. With no connection it's whatever this phone was shown before.
 */
export function useAdhkaarOpen(space: Pick<MySpace, 'id' | 'slug' | 'role'>): boolean | null {
  const open = adhkaarOpen(space);
  const named = useQuery({
    queryKey: ['my-adhkaar', space.id], retry: false, staleTime: 5 * 60_000,
    enabled: import.meta.env.VITE_ADHKAAR === 'true' && !open && space.slug === 'wmt',
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase().rpc('my_adhkaar', { p_space: space.id });
      if (error) throw error;
      return data === true;
    },
  });
  if (open || space.slug !== 'wmt') return open;
  if (named.data !== undefined) return named.data;
  return adhkaarOnThisPhone() || (named.fetchStatus === 'fetching' ? null : false);
}
