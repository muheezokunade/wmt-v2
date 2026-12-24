import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

/** SPACES-EXIT: what leaving a group would do now. until: paid until then, so they stay until then; null: out at once. */
export type LeavingWhy = 'already' | 'owner' | 'only_group' | 'leaving_other' | 'cancel_first' | 'payment_in_progress';
export type Leaving = { why: LeavingWhy | null; until: string | null; /** Already leaving, from a free trial. */ trial?: boolean };

export const leavingKey = (spaceId: string) => ['leaving-space', spaceId] as const;

/** Asked fresh each time the question opens: a payment can change the date. */
export function useLeaving(spaceId: string) {
  return useQuery({
    queryKey: leavingKey(spaceId), staleTime: 0,
    queryFn: async (): Promise<Leaving> => {
      const { data, error } = await supabase().rpc('leaving_space', { p_space: spaceId });
      if (error) throw error;
      return data as Leaving;
    },
  });
}

/** Leaves on the date they were shown; refused if it has changed since. */
export async function leaveSpace(spaceId: string, until: string | null): Promise<void> {
  const { error } = await supabase().rpc('leave_space', { p_space: spaceId, p_until: until });
  if (error) throw error;
}

export function leaveMessage(error: unknown): string {
  const text = typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : '';
  if (text.includes('date_changed')) return 'Something has changed since you opened this, so you haven’t left. Read it again, then choose.';
  if (['payment_in_progress', 'only_group', 'leaving_other', 'cancel_first', 'owner', 'already', 'not_allowed'].some((k) => text.includes(k))) return 'That changed while this was open, so you haven’t left. Close this and try again.';
  return 'That didn’t go through, so you haven’t left. Check your connection and try again.';
}
