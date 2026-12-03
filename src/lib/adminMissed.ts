import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import type { MissKind, MissStatus } from './missed';

/** The admin missed-day queue (A-01; 07 C5, C21; canvas "Admin console · Missed days"). */
export type QueueItem = {
  id: string;
  owner_id: string;
  member_id: string;
  day: string;
  kind: MissKind;
  due_at: string;
  min_seconds: number | null;
  amount_kobo: number | null;
  status: MissStatus;
  note: string | null;
  submitted_at: string | null;
  bailed_at: string | null;
  confirmed_at: string | null;
  file_id: string | null;
  owner: { first_name: string | null; time_zone: string };
  member: { first_name: string | null };
  file: { duration_seconds: number | null; mime: string } | null;
  pct: number | null;
};

export type Queue = { items: QueueItem[]; blocked3: Array<{ user_id: string; first_name: string | null }> };

export const queueKey = (spaceId: string) => ['admin-missed', spaceId] as const;

/** Open and submitted items, and those bailed out or confirmed in the last 7 days. */
export function useMissedQueue(spaceId: string) {
  return useQuery({
    queryKey: queueKey(spaceId),
    refetchInterval: 60_000,
    queryFn: async (): Promise<Queue> => {
      const db = supabase();
      const week = new Date(Date.now() - 7 * 86_400_000).toISOString();
      const { data, error } = await db
        .from('miss_items')
        .select('id, owner_id, member_id, day, kind, due_at, min_seconds, amount_kobo, status, note, submitted_at, bailed_at, confirmed_at, file_id')
        .eq('space_id', spaceId)
        .or(`status.in.(open,submitted),bailed_at.gte.${week},confirmed_at.gte.${week}`)
        .order('due_at');
      if (error) throw error;
      const rows = (data ?? []) as Array<Omit<QueueItem, 'owner' | 'member' | 'file' | 'pct'>>;
      const people = [...new Set(rows.flatMap((r) => [r.owner_id, r.member_id]))];
      const files = rows.map((r) => r.file_id).filter((f): f is string => Boolean(f));
      const since = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
      const [profiles, fileRows, results, blocked] = await Promise.all([
        people.length ? db.from('profiles').select('id, first_name, time_zone').in('id', people) : Promise.resolve({ data: [] }),
        files.length ? db.from('files').select('id, duration_seconds, mime').in('id', files) : Promise.resolve({ data: [] }),
        rows.length ? db.from('day_results').select('user_id, day, pct').eq('space_id', spaceId).in('user_id', [...new Set(rows.map((r) => r.member_id))]) : Promise.resolve({ data: [] }),
        db.from('day_results').select('user_id, day').eq('space_id', spaceId).eq('blocked', true).gte('day', since),
      ]);
      const byId = new Map(((profiles.data ?? []) as Array<{ id: string; first_name: string | null; time_zone: string }>).map((p) => [p.id, p]));
      const fileById = new Map(((fileRows.data ?? []) as Array<{ id: string; duration_seconds: number | null; mime: string }>).map((f) => [f.id, f]));
      const pctOf = new Map(((results.data ?? []) as Array<{ user_id: string; day: string; pct: number }>).map((r) => [`${r.user_id}:${r.day}`, r.pct]));
      const blockedDays = new Map<string, number>();
      for (const b of (blocked.data ?? []) as Array<{ user_id: string }>) blockedDays.set(b.user_id, (blockedDays.get(b.user_id) ?? 0) + 1);
      return {
        items: rows.map((r) => ({
          ...r,
          owner: { first_name: byId.get(r.owner_id)?.first_name ?? null, time_zone: byId.get(r.owner_id)?.time_zone ?? 'Africa/Lagos' },
          member: { first_name: byId.get(r.member_id)?.first_name ?? null },
          file: r.file_id ? (fileById.get(r.file_id) ?? null) : null,
          pct: pctOf.get(`${r.member_id}:${r.day}`) ?? null,
        })),
        blocked3: [...blockedDays.entries()].filter(([, n]) => n >= 3).map(([user_id]) => ({ user_id, first_name: byId.get(user_id)?.first_name ?? null })),
      };
    },
  });
}

export async function reviewItem(itemId: string, accept: boolean, note?: string): Promise<void> {
  const { error } = await supabase().rpc('review_miss_item', { p_item: itemId, p_accept: accept, p_note: note ?? null });
  if (error) throw new Error(error.message);
}

export type ItemState = 'overdue' | 'to_confirm' | 'due' | 'bailed' | 'confirmed';
/** Where an item stands for the admin. */
export function itemState(item: Pick<QueueItem, 'status' | 'due_at' | 'submitted_at'>, now = Date.now()): ItemState {
  if (item.status === 'bailed_out') return 'bailed';
  if (item.status === 'confirmed') return 'confirmed';
  if (item.status === 'submitted') return 'to_confirm';
  return Date.parse(item.due_at) <= now ? 'overdue' : 'due';
}
