import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { wentWrong } from './wentWrong';

/** Free days (DEC-17, D-12): days that don't count for anyone in the Space. */
export type FreeDay = { day: string; reason: string; created_at: string };

export const freeDaysKey = (spaceId: string) => ['free-days', spaceId] as const;

export function useFreeDays(spaceId: string) {
  return useQuery({
    queryKey: freeDaysKey(spaceId),
    queryFn: async () => {
      const { data, error } = await supabase().from('free_days').select('day, reason, created_at').eq('space_id', spaceId).order('day');
      if (error) throw error;
      return (data ?? []) as FreeDay[];
    },
  });
}

async function rpc(name: string, args: Record<string, unknown>) {
  const { error } = await supabase().rpc(name, args);
  if (error) throw new Error(error.message);
}
export const addFreeDay = (spaceId: string, day: string, reason: string) => rpc('add_free_day', { p_space: spaceId, p_day: day, p_reason: reason });
export const removeFreeDay = (spaceId: string, day: string) => rpc('remove_free_day', { p_space: spaceId, p_day: day });

const FAILURES: Record<string, string> = {
  day_passed: 'That day has already started. Free days can be added for today or later, and removed while still ahead.',
  already_free: 'That day is already a free day.',
  reason_needed: 'Say why, for example "Eid al-Fitr".',
  not_allowed: 'Only the group owner and admins can change free days.',
};
export function freeDayMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const key = Object.keys(FAILURES).find((k) => message.includes(k));
  return key ? (FAILURES[key] ?? '') : wentWrong(error);
}
