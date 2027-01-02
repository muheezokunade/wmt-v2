import { useQuery } from '@tanstack/react-query';
import { dayKey } from './dayKey';
import { uploadFile } from './files';
import type { Subscription } from './membership';
import { supabase } from './supabase';
import { wentWrong } from './wentWrong';

/**
 * PAUSE-REQUEST (Reviewer, 21 Dec; Muheez's decision): a pause is a request that an admin approves or
 * doesn't, for all her actions or some of them. Until it's approved her actions count as normal.
 */

export type PauseStatus = 'waiting' | 'approved' | 'not_approved' | 'cancelled';

export type MyPauseRequest = {
  id: string;
  start_day: string;
  end_day: string;
  effective_from: string | null;
  all_actions: boolean;
  status: PauseStatus;
  reason: string;
  note: string | null;
  has_photo: boolean;
  created_at: string;
  decided_at: string | null;
  by_admin: boolean;
  actions: string[];
};

export type AdminPauseRequest = {
  id: string;
  status: PauseStatus;
  start_day: string;
  end_day: string;
  effective_from: string | null;
  all_actions: boolean;
  reason: string;
  note: string | null;
  photo_file_id: string | null;
  created_at: string;
  decided_at: string | null;
  by_admin: boolean;
  member: { id: string; first_name: string | null; time_zone: string | null; gender?: 'brother' | 'sister' | null };
  family: string | null;
  actions: string[];
  /** END-PAUSE: the member's today while the pause can still be ended or cancelled; null once it can't. */
  ending?: { today: string } | null;
  /** END-PAUSE: the day an admin ended it, and how many past days counted again ("it was a mistake"). */
  ended_early_on?: string | null;
  end_counted?: number | null;
  /** PAUSE-PRAYERS: every one of the member's actions in its dates (or all of them), so the prayers are paused too. */
  prayers_too?: boolean;
  /** PAUSE-OVERDUE: what she owes now, by kind only, while the request waits. */
  overdue?: Array<'missed_day' | 'fee'>;
  history: {
    pauses: Array<{ start_day: string; end_day: string }>;
    partial_pauses: number;
    leave_days: number;
    pardons: number;
    missed_days: number;
  };
};

/** How long a request is (1 to 30 days) and the shortest reason (Muheez, 21 Dec). */
export const MAX_PAUSE_DAYS = 30;
export const MIN_REASON = 20;

/**
 * PAUSE-FEE (Muheez, 28 Dec): a pause made from this day on (Lagos) doesn't move the fee date; one made before it does. The
 * words follow it. The same date as the database's private.pause_fee_rule_from (20270222996000): change both together.
 * In the free days a pause goes on moving their end, whatever the date.
 */
export const PAUSE_FEE_RULE_FROM = '2027-01-01';

/** Whether a pause made at this moment (now, unless it says) moves the fee date. Made is when it's approved, or an admin adds it. */
export function pauseMovesFee(made?: string | null): boolean {
  const at = made ? new Date(made) : new Date();
  return dayKey(at, 'Africa/Lagos') < PAUSE_FEE_RULE_FROM;
}

/** PAUSE-PRAYERS (words approved by Muheez, #830 06:30): a pause of every action of the member's own pauses the prayers too. */
export const PRAYERS_TOO = 'The app won’t count your five daily prayers on those days either.';
export const PRAYERS_TOO_ADMIN = 'The app won’t count their five daily prayers on those days either.';
export const PRAYERS_COUNT = 'The five daily prayers still count.';
/** SOLAH-WORDS: while leaving a prayer doesn't make the day missed, they stay there to tick. */
export const prayersStay = (compulsory: boolean, whose: 'Your' | 'Their') => (compulsory ? PRAYERS_COUNT : `${whose} five daily prayers stay on ${whose.toLowerCase()} list.`);
/** The admin's sentence with the member's own word, where it sits under "All her actions" (Reviewer, #830 07:09). */
export const prayersTooFor = (possessive: string) => PRAYERS_TOO_ADMIN.replace('their', possessive);

/** Until an admin approves, nothing changes: the line she reads before she sends (the Reviewer's words, 21 Dec). */
export const PAUSE_PENDING_LINE = "Until an admin approves, your actions count as normal. If it isn't approved before the start day, that day counts.";

export const myPauseRequestsKey = (spaceId: string) => ['pause-requests', 'mine', spaceId] as const;
export const adminPauseRequestsKey = (spaceId: string) => ['pause-requests', 'admin', spaceId] as const;
export const waitingPauseRequestsKey = (spaceId: string) => ['pause-requests', 'waiting', spaceId] as const;

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export function useMyPauseRequests(spaceId: string, enabled = true) {
  return useQuery({
    queryKey: myPauseRequestsKey(spaceId),
    enabled,
    queryFn: async () => (await rpc<MyPauseRequest[] | null>('my_pause_requests', { p_space: spaceId })) ?? [],
  });
}

export function useAdminPauseRequests(spaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: adminPauseRequestsKey(spaceId),
    enabled,
    queryFn: async () => (await rpc<AdminPauseRequest[] | null>('pause_requests_for_admin', { p_space: spaceId })) ?? [],
  });
}

/** A pause she booked herself before PAUSE-REQUEST: no request stands behind it. */
export type BookedPause = { id: string; start_day: string; end_day: string; created_at: string };
export const bookedPausesKey = (spaceId: string) => ['pause-requests', 'booked', spaceId] as const;

/** Her booked pauses that aren't over. RLS shows a member her own rows; an admin sees everyone's, so ask by member. */
export function useBookedPauses(spaceId: string, userId: string | null, today: string) {
  return useQuery({
    queryKey: bookedPausesKey(spaceId),
    enabled: Boolean(userId),
    queryFn: async () => {
      const db = supabase();
      const [pauses, asked] = await Promise.all([
        db.from('pauses').select('id, start_day, end_day, created_at').eq('space_id', spaceId).eq('user_id', userId as string)
          .is('cancelled_at', null).gte('end_day', today).order('start_day'),
        db.from('pause_requests').select('pause_id').eq('space_id', spaceId).eq('user_id', userId as string).not('pause_id', 'is', null),
      ]);
      if (pauses.error) throw pauses.error;
      if (asked.error) throw asked.error;
      const fromRequest = new Set((asked.data as Array<{ pause_id: string }>).map((r) => r.pause_id));
      return (pauses.data as BookedPause[]).filter((p) => !fromRequest.has(p.id));
    },
  });
}

export const cancelBookedPause = (id: string) => rpc<null>('cancel_booked_pause', { p_pause: id });

/** For the count beside "Pause requests" on You (admins only; RLS shows a member only her own). */
export function useWaitingPauseRequests(spaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: waitingPauseRequestsKey(spaceId),
    enabled,
    queryFn: async () => {
      const { count, error } = await supabase()
        .from('pause_requests')
        .select('id', { count: 'exact', head: true })
        .eq('space_id', spaceId)
        .eq('status', 'waiting');
      if (error) throw error;
      return count ?? 0;
    },
  });
}

export async function requestPause(args: {
  spaceId: string;
  start: string;
  end: string;
  allActions: boolean;
  taskIds: string[];
  reason: string;
  photo?: File | null;
}): Promise<string> {
  const photo = args.photo ? await uploadFile({ spaceId: args.spaceId, kind: 'pause_photo', blob: args.photo }) : null;
  try {
    return await rpc<string>('request_pause', {
      p_space: args.spaceId, p_start: args.start, p_end: args.end, p_all_actions: args.allActions,
      p_task_ids: args.allActions ? [] : args.taskIds, p_reason: args.reason.trim(), p_photo: photo?.id ?? null,
    });
  } catch (err) {
    // The request was refused, so its photo isn't needed (one a request does use is never discarded).
    if (photo) await rpc<null>('discard_pause_photo', { p_file: photo.id }).catch(() => undefined);
    throw err;
  }
}

export const cancelPauseRequest = (id: string) => rpc<null>('cancel_pause_request', { p_request: id });

export const decidePauseRequest = (id: string, approve: boolean, note: string) =>
  rpc<null>('decide_pause_request', { p_request: id, p_approve: approve, p_note: note.trim() || null });

export const adminCreatePause = (args: { spaceId: string; memberId: string; start: string; end: string; reason: string }) =>
  rpc<string>('admin_create_pause', {
    p_space: args.spaceId, p_member: args.memberId, p_start: args.start, p_end: args.end, p_all_actions: true,
    p_task_ids: [], p_reason: args.reason.trim(),
  });

/** END-PAUSE: what one way of ending would do, from the server's dry run. */
export type EndWay = { started: boolean; counted: number; kept: number; fee_after: string | null; /** A mistake seen the same day: cancelled, today counts. */ today_counts?: boolean };
/** END-PAUSE: the member's today, their fee date now, and each way: null where that way can't be used. */
export type EndPreview = { today: string; fee_now: string | null; end: EndWay | null; mistake: EndWay | null };
export const endPreviewKey = (request: string) => ['pause-requests', 'end-preview', request] as const;
export function useEndPreview(request: string | null) {
  return useQuery({
    queryKey: endPreviewKey(request ?? ''),
    enabled: Boolean(request),
    staleTime: 0,
    queryFn: () => rpc<EndPreview>('admin_end_pause_preview', { p_request: request }),
  });
}

/** "2 days will count. 1 stays paused.", leaving out a zero (Reviewer, #830 07:09). */
export function endCountWords(counted: number, kept: number): string {
  const count = counted === 0 ? '' : counted === 1 ? '1 day will count.' : `${counted} days will count.`;
  const stay = kept === 0 ? '' : kept === 1 ? '1 stays paused.' : `${kept} stay paused.`;
  return [count, stay].filter(Boolean).join(' ') || 'No past day to count.';
}

/** END-PAUSE (20270222899000): an admin ends a pause (or cancels one that hasn't started), with a reason. */
export const adminEndPause = (request: string, mistake: boolean, reason: string) =>
  rpc<{ started: boolean; counted: number; kept: number }>('admin_end_pause', { p_request: request, p_mistake: mistake, p_reason: reason.trim() });

/** END-PAUSE: before an admin's pause is saved, how many actions the member ticked today and yesterday (counts only). */
export type MemberTicks = { today: number; yesterday: number };
export const memberTicksKey = (spaceId: string, member: string) => ['pause-requests', 'member-ticks', spaceId, member] as const;
export function useMemberTicks(spaceId: string, member: string | null) {
  return useQuery({
    queryKey: memberTicksKey(spaceId, member ?? ''),
    enabled: Boolean(member),
    staleTime: 0,
    queryFn: () => rpc<MemberTicks>('admin_member_ticks', { p_space: spaceId, p_member: member }),
  });
}

/** "Tue 3 Mar", or "Tue 3 Mar to Thu 5 Mar". */
export function pauseDates(start: string, end: string): string {
  const day = (iso: string) =>
    new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
  return start === end ? day(start) : `${day(start)} to ${day(end)}`;
}

/** Days from start to end, both counted. */
export function pauseLength(start: string, end: string): number {
  return Math.round((Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86_400_000) + 1;
}

/**
 * What cancelling a pause of all her actions does to her fee, as private.pause_moves_fee does it: an active
 * membership's next charge, if the pause was made before PAUSE_FEE_RULE_FROM, or a trial's end, comes back by the pause's
 * length. Nothing else moves.
 */
/** NEWCOMERS (891000): when the free days start later than the first tick (free_from), only a pause's days from then on
 *  move their end, as in private.pause_moves_fee. How many count, and, until that day, the words for when they start. */
type Waiting = { start?: string; end?: string; trialDays?: number | null; /** When the pause was made; now, if it's still to be. */ made?: string | null };
function waiting(sub: Subscription | null | undefined, days: number, w: Waiting | undefined, now = Date.now()) {
  if (sub?.status !== 'trialing' || !sub.free_from) return null;
  const from = sub.free_from;
  const counted = !w?.start || !w.end ? days : w.end >= from ? pauseLength(w.start > from ? w.start : from, w.end) : 0;
  if (Date.parse(`${from}T00:00:00`) <= now) return { counted, starts: null };
  const name = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${from}T12:00:00Z`));
  return { counted, starts: `Your ${w?.trialDays ? `${w.trialDays} days` : 'free days'}${counted ? '' : ' still'} start on ${name}` };
}

export function feeMoveLine(sub: Subscription | null | undefined, days: number, w?: Waiting): string {
  const trial = sub?.status === 'trialing';
  const later = waiting(sub, days, w);
  if (later?.starts && !later.counted) return ` ${later.starts}.`;
  if (later) days = later.counted;
  if (!days) return '';
  const at = trial ? sub.trial_ends_at : sub?.status === 'active' && pauseMovesFee(w?.made) ? sub.next_charge_at : null;
  if (!at) return '';
  const day = (ms: number) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(ms));
  const [now, back] = [day(Date.parse(at)), day(Date.parse(at) - days * 86_400_000)];
  if (later?.starts) return ` ${later.starts} and end on ${back} instead of ${now}.`;
  return trial ? ` Your ${w?.trialDays ? `${w.trialDays} days` : 'free days'} end on ${back} instead of ${now}.` : ` Your next fee moves back from ${now} to ${back}.`;
}

/** What a pause of all her actions does to her fee once an admin approves it: the other way round (private.pause_moves_fee). */
export function feePausedLine(sub: Subscription | null | undefined, days: number, w?: Waiting): string {
  const trial = sub?.status === 'trialing';
  const notYet = waiting(sub, days, w);
  if (notYet?.starts && !notYet.counted) return `${notYet.starts}.`;
  if (notYet) days = notYet.counted;
  if (!days) return '';
  const at = trial ? sub.trial_ends_at : sub?.status === 'active' && pauseMovesFee(w?.made) ? sub.next_charge_at : null;
  if (!at) return '';
  const day = (ms: number) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(ms));
  const [now, later] = [day(Date.parse(at)), day(Date.parse(at) + days * 86_400_000)];
  if (notYet?.starts) return `${notYet.starts} and would end on ${later} instead of ${now}.`;
  return trial ? `Your ${w?.trialDays ? `${w.trialDays} days` : 'free days'} would end on ${later} instead of ${now}.` : `Your next fee would move from ${now} to ${later}.`;
}

/** The days a pause or a leave day can start on, from one date to another, as "Wed 23 Dec". */
export function dayOptions(from: string, to: string, without: (day: string) => boolean = () => false): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) if (!without(day)) days.push(day);
  return days;
}

/** A yyyy-mm-dd some days after another. */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const STATUS_WORD: Record<PauseStatus, string> = {
  waiting: 'Waiting for an admin',
  approved: 'Approved',
  not_approved: 'Not approved',
  cancelled: 'Cancelled',
};

const FAILURES: Record<string, string> = {
  start_tomorrow: 'A pause starts tomorrow at the earliest.',
  start_today: 'A pause starts today at the earliest.',
  one_to_thirty: 'A pause is 1 to 30 days.',
  reason_too_short: `Say a little more: at least ${MIN_REASON} characters.`,
  reason_too_long: 'Keep the reason under 1,000 characters.',
  bad_actions: 'Pick actions from your goals for those days.',
  bad_photo: 'That photo didn’t upload. Try adding it again.',
  overlaps_pause: 'You already have a pause or a request for some of those days.',
  already_started: 'It has started, so it can’t be cancelled now.',
  already_decided: 'That request has already been decided.',
  note_required: 'Add a note to say why it isn’t approved.',
  too_late: 'Those days have passed, so there’s nothing left to pause.',
  not_a_member: 'They aren’t a member of this group.',
  not_allowed: 'Only the group’s admins can do that.',
  not_found: 'That request is no longer there.',
  not_running: 'That pause has already ended, so there’s nothing left to end.',
  not_for_some_actions: 'A pause of some actions can only be ended from today.',
  too_large: 'That photo is over 10 MB.',
  invalid_file: 'That file can’t be used. Send a photo or a PDF.',
};

export function pauseMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const key = Object.keys(FAILURES).find((k) => message.includes(k));
  return key ? (FAILURES[key] ?? '') : wentWrong(error);
}
