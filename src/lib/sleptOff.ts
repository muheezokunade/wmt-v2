import { useQuery } from '@tanstack/react-query';
import { peopleOrNone } from './people';
import { supabase } from './supabase';
import { wentWrong } from './wentWrong';

/**
 * D-21 "I slept off" (#27, 17 Dec): one voucher a calendar month (the month it is used, no
 * carry-over) reopens one missed day, so the member can tick it as if it were before 11pm. Every
 * tick on it re-closes the day on the server (close_member_day), so the %, coins, XP, streak and
 * belt are worked out again as for a normal day.
 */
export type SleptOffState = {
  enabled: boolean;
  month: string;
  available: boolean;
  used: { day: string; used_at: string; open_until: string; open: boolean } | null;
  /** Missed days use_slept_off would refuse: missed because ticking was paused, or with a pardon still being decided. */
  refused?: string[];
};

export type SleptOffTask = { id: string; title: string; must: boolean; builtin: string | null; done: boolean };
export type SleptOffDay = {
  day: string;
  open_until: string;
  open: boolean;
  status: string | null;
  pct: number;
  standard_pct: number;
  tasks: SleptOffTask[];
};

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const sleptOffKey = (spaceId: string) => ['slept-off', spaceId] as const;
export const sleptOffDayKey = (spaceId: string, day: string) => ['slept-off-day', spaceId, day] as const;

/** The days, or none if they don't come in 3 seconds. */
const inTime = (days: PromiseLike<{ data: Array<{ day: string }> | null }>): Promise<Array<{ day: string }>> => Promise.race([
  Promise.resolve(days).then((d) => d.data ?? []),
  new Promise<Array<{ day: string }>>((none) => { setTimeout(() => none([]), 3000); }),
]);

export function useSleptOff(spaceId: string, userId: string | null, enabled = true) {
  return useQuery({
    queryKey: sleptOffKey(spaceId),
    enabled: Boolean(userId) && enabled,
    queryFn: async (): Promise<SleptOffState> => {
      const db = supabase();
      const since = new Date(Date.now() - 31 * 86_400_000).toISOString().slice(0, 10);
      // Together, so the button never shows and then goes. If the days can't be read, or not in 3 seconds, it still shows: the
      // server has the last word.
      const [state, blocked, pardons] = await Promise.all([
        rpc<SleptOffState>('slept_off_state', { p_space: spaceId }),
        inTime(db.from('day_results').select('day').eq('space_id', spaceId).eq('user_id', userId as string)
          .eq('status', 'missed').eq('blocked', true).gte('day', since)),
        inTime(db.from('pardon_requests').select('day').eq('space_id', spaceId).eq('member_id', userId as string)
          .eq('status', 'open').gte('day', since)),
      ]);
      return { ...state, refused: [...blocked, ...pardons].map((d) => d.day) };
    },
  });
}

export function useSleptOffDay(spaceId: string, day: string | undefined) {
  return useQuery({
    queryKey: sleptOffDayKey(spaceId, day ?? 'none'),
    enabled: Boolean(day),
    refetchInterval: 60_000,
    queryFn: () => rpc<SleptOffDay>('slept_off_day', { p_space: spaceId, p_day: day }),
  });
}

/** Whether "I slept off" can be offered for this missed day. The server decides; this only hides the button. */
export function canSleptOff(state: SleptOffState | undefined, day: string, status: string | null | undefined = 'missed'): boolean {
  return Boolean(state?.enabled && state.available && status === 'missed' && !state.refused?.includes(day));
}

export const spendSleptOff = (spaceId: string, day: string) =>
  rpc<{ day: string; used_at: string; open_until: string }>('use_slept_off', { p_space: spaceId, p_day: day });

export const tickReopenedDay = (taskId: string, day: string, done: boolean) =>
  rpc<{ done: number; total: number; pct: number }>('set_task_done', {
    p_task: taskId, p_day: day, p_done: done, p_mutation: crypto.randomUUID(), p_ticked_at: null,
  });

const FAILURES: Record<string, string> = {
  slept_off_used: "You've already used your I slept off this month.",
  slept_off_off: "I slept off isn't on in this group.",
  not_missed: "That day isn't a missed day, so there's nothing to reopen.",
  day_blocked: 'That day was missed because ticking was paused, so I slept off can’t reopen it.',
  pardon_open: 'A pardon for that day is being decided. Wait for the panel first.',
  not_reopened: "That day isn't open to tick.",
  day_locked: 'The day closed again at 11pm, so that tick didn’t count.',
  ticking_blocked: 'Something else is overdue, so ticking is paused until it’s done.',
  not_allowed: "This isn't yours to change.",
};
export function sleptOffMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const key = Object.keys(FAILURES).find((k) => message.includes(k));
  return key ? (FAILURES[key] ?? '') : wentWrong(error);
}

/** "Wed 10 Mar" for a calendar day. */
export const sleptOffDayName = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));

/** For owners and admins: every use in the Space, newest first (RLS shows members only their own). */
export type SleptOffUse = {
  id: string; user_id: string; day: string; used_at: string; open_until: string; first_name: string | null;
  time_zone: string;
  /** How the reopened day stands now (day_results), or null when that isn't known. */
  status: string | null;
};
/** P-45: what came of it. A reopened day that ends above the standard is no longer missed. */
export function sleptOffOutcome(use: Pick<SleptOffUse, 'status' | 'open_until'>, now = Date.now()): 'on_track' | 'open' | 'missed' | null {
  if (use.status && use.status !== 'missed') return 'on_track';
  if (Date.parse(use.open_until) > now) return 'open';
  return use.status ? 'missed' : null;
}
export const sleptOffUsesKey = (spaceId: string) => ['admin-slept-off', spaceId] as const;
export function useSleptOffUses(spaceId: string, allowed: boolean) {
  return useQuery({
    queryKey: sleptOffUsesKey(spaceId),
    enabled: allowed,
    queryFn: async (): Promise<SleptOffUse[]> => {
      const db = supabase();
      const { data, error } = await db.from('slept_off_uses').select('id, user_id, day, used_at, open_until')
        .eq('space_id', spaceId).order('used_at', { ascending: false }).limit(200);
      if (error) throw error;
      const rows = (data ?? []) as Array<Omit<SleptOffUse, 'first_name' | 'time_zone' | 'status'>>;
      if (rows.length === 0) return [];
      // Each question brings back every one of its members on every one of its days, and the API returns at most 1,000 rows. So 30
      // uses at a time: 900 at most. All 200 at once left the oldest with no outcome once many members had used theirs.
      const parts = Array.from({ length: Math.ceil(rows.length / 30) }, (_, i) => rows.slice(i * 30, (i + 1) * 30));
      const [people, ...results] = await Promise.all([
        peopleOrNone(rows.map((r) => r.user_id)),
        ...parts.map((part) => db.from('day_results').select('user_id, day, status').eq('space_id', spaceId)
          .in('user_id', [...new Set(part.map((r) => r.user_id))]).in('day', [...new Set(part.map((r) => r.day))])),
      ]);
      const failed = results.find((r) => r.error)?.error;
      if (failed) throw failed;
      const days = results.flatMap((r) => (r.data ?? []) as Array<{ user_id: string; day: string; status: string }>);
      const statusOf = new Map(days.map((d) => [`${d.user_id}:${d.day}`, d.status]));
      return rows.map((r) => ({
        ...r, first_name: people.get(r.user_id)?.first_name ?? null, time_zone: people.get(r.user_id)?.time_zone ?? 'Africa/Lagos',
        status: statusOf.get(`${r.user_id}:${r.day}`) ?? null,
      }));
    },
  });
}
