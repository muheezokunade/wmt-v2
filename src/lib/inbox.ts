import { useContext, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SpaceContext } from '../app/space';
import { useAuth } from './auth';
import { useMyMissItems } from './missed';
import { isSupabaseConfigured, supabase } from './supabase';

/**
 * The bell and the Notifications inbox (G-20; 07 C13). The inbox is D-08's notifications table
 * (RLS: only the member's own). Only items that have reached the member count: send_after has
 * passed. The count refreshes every minute and when the app comes back into view.
 */
export type InboxItem = {
  id: string;
  kind: 'morning' | 'nudge' | 'last_call' | 'deadline' | 'system';
  /** NOTIF-1/2/3: what it's about (a member can turn each off); null for the older reminders. */
  topic?: string | null;
  title: string;
  body: string;
  url: string;
  read_at: string | null;
  send_after: string;
};

export const inboxKey = (userId: string | null) => ['inbox', userId] as const;
export const unreadKey = (userId: string | null) => ['inbox-unread', userId] as const;

export function useInbox() {
  const userId = useAuth().user?.id ?? null;
  return useQuery({
    queryKey: inboxKey(userId),
    enabled: Boolean(userId) && isSupabaseConfigured,
    refetchInterval: 60_000,
    queryFn: async (): Promise<InboxItem[]> => {
      const { data, error } = await supabase()
        .from('notifications')
        .select('id, kind, title, body, url, read_at, send_after, topic')
        .neq('kind', 'salah') // SALAH-ALERTS: five a day would bury everything else; they live on the phone only.
        .lte('send_after', new Date().toISOString())
        .order('send_after', { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as InboxItem[];
    },
  });
}

/** The bell's red count on every tab header. */
export function useUnreadCount(): number {
  const userId = useAuth().user?.id ?? null;
  const queryClient = useQueryClient();
  // G-20 (audit, 6 Dec): a push that arrives while the app is open refreshes the count at once.
  useEffect(() => {
    const worker = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
    if (!worker) return;
    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type !== 'wmt-push') return;
      void queryClient.invalidateQueries({ queryKey: unreadKey(userId) });
      void queryClient.invalidateQueries({ queryKey: ['inbox'] });
    };
    worker.addEventListener('message', onMessage);
    return () => worker.removeEventListener('message', onMessage);
  }, [queryClient, userId]);
  const query = useQuery({
    queryKey: unreadKey(userId),
    enabled: Boolean(userId) && isSupabaseConfigured,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<number> => {
      const { count, error } = await supabase()
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .is('read_at', null)
        .neq('kind', 'salah')
        .lte('send_after', new Date().toISOString());
      if (error) throw error;
      return count ?? 0;
    },
  });
  // B-02: the bell never says nothing while a missed day still needs her. Read from what Today already loaded, so the
  // tabs ask for nothing more. The larger of the two, because "Yesterday was missed" is often one of the unread already.
  const spaceId = useContext(SpaceContext)?.id;
  const owed = useMyMissItems(spaceId ?? 'none', userId, false);
  return Math.max(query.data ?? 0, (owed.data ?? []).filter((i) => i.status === 'open').length);
}

/** Marks items read (all of them without ids). */
export async function markRead(ids?: string[]): Promise<void> {
  const { error } = await supabase().rpc('mark_notifications_read', ids ? { p_ids: ids } : {});
  if (error) throw new Error(error.message);
}

export type InboxRow = { key: string; ids: string[]; title: string; body: string; url: string; at: string; unread: boolean; count: number; kind: InboxItem['kind']; topic?: string | null };
export type InboxGroups = { today: InboxRow[]; yesterday: InboxRow[]; earlier: InboxRow[] };

const localDay = (iso: string, timeZone?: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

/** Today, Yesterday (shown as one digest row) and Earlier; the same reminder on the same day collapses into one row. */
export function groupInbox(items: InboxItem[], now = Date.now(), timeZone?: string): InboxGroups {
  const today = localDay(new Date(now).toISOString(), timeZone);
  const yesterday = localDay(new Date(now - 86_400_000).toISOString(), timeZone);
  const groups: InboxGroups = { today: [], yesterday: [], earlier: [] };
  const byKey = new Map<string, InboxRow>();
  for (const item of items) {
    const day = localDay(item.send_after, timeZone);
    const group = day === today ? groups.today : day === yesterday ? groups.yesterday : groups.earlier;
    const key = `${day}|${item.kind}|${item.title}`;
    const row = byKey.get(key);
    if (row) {
      row.ids.push(item.id);
      row.count += 1;
      row.unread ||= !item.read_at;
      continue;
    }
    const next: InboxRow = { key, ids: [item.id], title: item.title, body: item.body, url: item.url, at: item.send_after, unread: !item.read_at, count: 1, kind: item.kind, topic: item.topic ?? null };
    byKey.set(key, next);
    group.push(next);
  }
  return groups;
}

/** The badge says what kind of item it is (review on #45): clock, sun, mic, receipt, people, target, bell. */
export type Badge = 'clock' | 'sun' | 'mic' | 'receipt' | 'people' | 'target' | 'bell' | 'medal' | 'reply';
export function badgeFor(kind: InboxItem['kind'], title: string, topic?: string | null): Badge {
  if (kind === 'last_call') return 'clock';
  // NOTIF-1/2/3: voice notes waiting, a buddy's voice note and the morning after a miss are about a voice note; a
  // nudge from the family is about people.
  if (topic === 'voice_notes_waiting' || topic === 'missed_day') return 'mic';
  if (topic === 'buddy') return /voice note/i.test(title) ? 'mic' : 'people';
  // NOTIF-4/5: a belt or a medal, and a reply on her rant or du'a.
  if (topic === 'belt' || topic === 'medal') return 'medal';
  if (topic === 'reply') return 'reply';
  if (kind === 'morning') return 'sun';
  if (kind === 'nudge') return 'target';
  if (kind === 'deadline') return /donation|proof/i.test(title) ? 'receipt' : 'mic';
  return /checking on you/i.test(title) ? 'people' : 'bell';
}
