import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import type { MissedReason } from './today';

/** UNDO-MISS (Muheez, 22 Dec): an admin undoes a day that wrongly counted as missed (database: undo_missed_day). */
type Person = { id: string; first_name: string | null };
export type MissedDay = {
  day: string;
  /** PRAYERS-APART: none for a day missed for a compulsory item from the start date. */
  pct: number | null;
  /** WHY-MISSED: the close's own reason. */
  reason?: MissedReason | null;
  /** Something was overdue at the lock, so ticking was blocked. */
  blocked: boolean;
  must_missed: boolean | null;
  pardon_open: boolean;
  own: boolean;
  member: Person;
};
/** `reason` is null for a day the app put right itself: an admin always gives one. */
export type UndoneDay = { day: string; reason: string | null; followed: boolean; undone_at: string; by: string | null; member: Person };
/** SYNC-LATER part B: ticks that reached us after their day's lock, by member and day (90 days). */
export type LateTicks = { day: string; ticks: number; made_from: string; made_to: string; arrived: string; status: 'counts' | 'missed' | null; member: Person };
export type MissedDays = { missed: MissedDay[]; undone: UndoneDay[]; late?: LateTicks[] };
export type UndoResult = {
  undone: Array<{ user_id: string; first_name: string | null; day: string; followed: boolean }>;
  /** The admin's own days that would have come undone too: left as missed, for another admin. */
  kept_own: string[];
};

export const MIN_UNDO_REASON = 10;
export const undoMissedKey = (spaceId: string) => ['admin-undo-missed', spaceId] as const;

export function useMissedDays(spaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: undoMissedKey(spaceId),
    enabled,
    queryFn: async (): Promise<MissedDays> => {
      const db = supabase();
      const [{ data, error }, from] = await Promise.all([
        db.rpc('missed_days_for_admin', { p_space: spaceId }),
        // PRAYERS-APART: the start date, so a MUST left from it reads as one "compulsory" form before 20270222997900 sends it.
        db.from('space_settings').select('prayers_apart_from').eq('space_id', spaceId).maybeSingle()
          .then((r) => (r.error ? null : (r.data as { prayers_apart_from: string | null } | null)?.prayers_apart_from ?? null), () => null),
      ]);
      if (error) throw error;
      const days = data as MissedDays;
      return { ...days, missed: days.missed.map((d) => compulsoryForm(d, from)) };
    },
  });
}

export async function undoMissedDay(spaceId: string, userId: string, day: string, reason: string): Promise<UndoResult> {
  const { data, error } = await supabase().rpc('undo_missed_day', { p_space: spaceId, p_user: userId, p_day: day, p_reason: reason.trim() });
  if (error) throw new Error(error.message);
  return data as UndoResult;
}

/** "Sun 20 Dec". */
export const shortDay = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));

/** PRAYERS-APART: from the start date a MUST and a prayer read the same to anyone but the member, with no %. */
export function compulsoryForm(d: MissedDay, from: string | null): MissedDay {
  const compulsory = d.reason === 'compulsory' || (Boolean(from) && d.day >= (from as string) && !d.blocked && (d.reason === 'must' || (d.reason == null && d.must_missed)));
  return compulsory ? { ...d, reason: 'compulsory', pct: null, must_missed: null } : d;
}

/** Why the day closed as missed, in the order the close checks (close_member_day). */
export function whyMissed(d: Pick<MissedDay, 'blocked' | 'must_missed' | 'pct' | 'reason'>): string {
  if (d.reason === 'compulsory') return 'A compulsory action was left undone.';
  const score = `${d.pct}% done`;
  if (d.blocked) return `${score} · ticking was blocked by something overdue`;
  if (d.must_missed) return `${score} · a MUST action was left`;
  return score;
}

/** What the admin reads after: the day chosen, any that followed from it, and their own that didn't. */
export function undoneWords(result: UndoResult): string {
  const name = (r: UndoResult['undone'][number]) => `${r.first_name ?? 'A member'}, ${shortDay(r.day)}`;
  const chosen = result.undone.filter((r) => !r.followed).map(name).join('; ');
  const after = result.undone.filter((r) => r.followed);
  const out = [`Undone: ${chosen}.`];
  if (after.length) out.push(`Also undone, because they were missed only for that reason: ${after.map(name).join('; ')}.`);
  if (result.kept_own.length) {
    out.push(`Your own ${result.kept_own.length === 1 ? 'day' : 'days'} on ${result.kept_own.map(shortDay).join(' and ')} ${result.kept_own.length === 1 ? 'stays' : 'stay'} missed: another admin can undo ${result.kept_own.length === 1 ? 'it' : 'them'}.`);
  }
  return out.join(' ');
}

const FAILURES: Record<string, string> = {
  reason_too_short: `Say a little more: at least ${MIN_UNDO_REASON} characters.`,
  reason_too_long: 'Keep the reason under 500 characters.',
  not_missed: 'That day no longer counts as missed. Refresh and look again.',
  too_old: 'That day is more than 31 days ago, so it can’t be undone.',
  pardon_open: 'The pardon panel is voting on that day. Wait for its answer first.',
  own_day: 'You can’t undo your own missed day. Another admin can.',
  not_allowed: 'Only the group’s owner and admins can do that.',
  not_found: 'That member is no longer in this group.',
  space_paused: 'This group is paused, so nothing can change until it’s back.',
};
export function undoMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const key = Object.keys(FAILURES).find((k) => message.includes(k));
  if (key) return FAILURES[key]!;
  if (/network|fetch|timeout/i.test(message)) return 'No connection. Check your internet and try again.';
  return 'Something went wrong on our side. Please try again.';
}
