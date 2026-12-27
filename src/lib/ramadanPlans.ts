import { useQuery } from '@tanstack/react-query';
import type { RamadanDays } from './coach';
import { supabase } from './supabase';

/** COACH-RAMADAN: only a build whose Privacy page says so offers it (deploy.yml: every build with the coach, unless COACH_RAMADAN_OFF). The database has its own switch. */
export const RAMADAN_BUILT = import.meta.env.VITE_COACH_RAMADAN === 'true';

/** The month a plan is saved in: the one its first day is in. The database makes the rest of it when that month ends. */
export const ramadanMonth = (days: RamadanDays) => `${days.starts.slice(0, 7)}-01`;

const NONE: ReadonlySet<string> = new Set();
/** The plans of a month that ended with Ramadan, so "Plan the month" doesn't offer to keep them. If it can't be read, nothing changes there: the database leaves them out by itself. */
export function useEndedPlans(spaceId: string, userId: string | null, month: string, next: string): ReadonlySet<string> {
  const read = useQuery({
    queryKey: ['goals', 'ended', spaceId, userId, month], enabled: RAMADAN_BUILT && Boolean(userId), retry: false,
    queryFn: async () => {
      const { data, error } = await supabase().from('goals').select('id').eq('space_id', spaceId).eq('owner_id', userId as string).eq('month', month).lt('ends_on', next);
      if (error) throw error;
      return new Set((data ?? []).map((g) => g.id as string));
    },
  });
  return read.data ?? NONE;
}
