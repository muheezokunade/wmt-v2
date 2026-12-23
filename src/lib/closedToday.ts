import { useQuery } from '@tanstack/react-query';
import { pendingEntries } from './journalQueue';
import { offlineOn, openOffline } from './offline';
import { supabase } from './supabase';

/** Has the member closed this day already (from the server or the queue)? In a file of its own because Today's first download needs this much of journal.ts and no more. */
export function useClosedToday(spaceId: string, userId: string | null, day: string | null, enabled = true) {
  return useQuery({
    queryKey: ['journal-closed', spaceId, userId, day],
    enabled: Boolean(userId && day) && enabled,
    // OFFLINE-1: the phone may know, without a connection.
    ...(offlineOn && { networkMode: 'offlineFirst' as const }),
    queryFn: async () => {
      if (offlineOn && (await (await openOffline(userId as string)).store.isClosed(spaceId, day as string))) return true;
      if (!offlineOn && pendingEntries(userId as string).some((e) => e.space_id === spaceId && e.day === day)) return true;
      const { count, error } = await supabase()
        .from('journal_entries')
        .select('id', { count: 'exact', head: true })
        .eq('space_id', spaceId)
        .eq('user_id', userId as string)
        .eq('day', day as string);
      if (error) throw error;
      return (count ?? 0) > 0;
    },
  });
}
