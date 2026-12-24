import { useQuery } from '@tanstack/react-query';
import { uploadFile } from './files';
import { supabase } from './supabase';
import type { Action, Anchor, Schedule } from './goals';
import { wentWrong } from './wentWrong';

/**
 * CHANGE-REQUEST (Reviewer, 21 Dec; Muheez's decision): outside the month-end window a member asks to edit or
 * delete an action, with a reason, and an admin approves or doesn't (the same route as PAUSE-REQUEST). Until it's
 * approved the action counts as it is now; approved, it changes from her next day.
 */

export type RequestStatus = 'waiting' | 'approved' | 'not_approved' | 'cancelled';
export type ChangeKind = 'edit' | 'delete';

/** The action as a request records it (database: private.action_snapshot). */
export type ActionShape = {
  title: string;
  schedule: Schedule;
  days: number[] | null;
  anchor: Anchor;
  at_time: string | null;
  must: boolean;
  amount: number;
  target: string | null;
};

export type MyActionRequest = {
  id: string;
  kind: ChangeKind;
  task_id: string | null;
  series_id: string;
  goal_id: string | null;
  before: ActionShape;
  after: ActionShape | null;
  status: RequestStatus;
  reason: string;
  note: string | null;
  has_photo: boolean;
  effective_from: string | null;
  created_at: string;
  decided_at: string | null;
};

export type AdminActionRequest = {
  id: string;
  kind: ChangeKind;
  status: RequestStatus;
  before: ActionShape;
  after: ActionShape | null;
  reason: string;
  note: string | null;
  /** OWNER-ONLY (800000): the photo is the owner's; an admin is told there is one. */
  photo_file_id: string | null;
  has_photo?: boolean;
  effective_from: string | null;
  created_at: string;
  decided_at: string | null;
  goal: string | null;
  member: { id: string; first_name: string | null; gender: 'brother' | 'sister' | null; time_zone: string | null };
  family: string | null;
  history: {
    pause_requests: number;
    change_requests: number;
    pauses: Array<{ start_day: string; end_day: string }>;
    leave_days: number;
    pardons: number;
    missed_days: number;
  };
};

export const MIN_REASON = 20;
/** The line she reads before sending (the Reviewer's words, 21 Dec). */
export const CHANGE_PENDING_LINE = 'Until an admin approves, your action counts as it is now.';

export const myActionRequestsKey = (spaceId: string) => ['action-requests', 'mine', spaceId] as const;
export const adminActionRequestsKey = (spaceId: string) => ['action-requests', 'admin', spaceId] as const;
export const waitingActionRequestsKey = (spaceId: string) => ['action-requests', 'waiting', spaceId] as const;

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export function useMyActionRequests(spaceId: string, enabled = true) {
  return useQuery({
    queryKey: myActionRequestsKey(spaceId),
    enabled,
    queryFn: async () => (await rpc<MyActionRequest[] | null>('my_action_requests', { p_space: spaceId })) ?? [],
  });
}

export function useAdminActionRequests(spaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: adminActionRequestsKey(spaceId),
    enabled,
    queryFn: async () => (await rpc<AdminActionRequest[] | null>('action_requests_for_admin', { p_space: spaceId })) ?? [],
  });
}

/** For the count beside "Requests" on You (admins only; RLS shows a member only her own). */
export function useWaitingActionRequests(spaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: waitingActionRequestsKey(spaceId),
    enabled,
    queryFn: async () => {
      const { count, error } = await supabase()
        .from('action_requests')
        .select('id', { count: 'exact', head: true })
        .eq('space_id', spaceId)
        .eq('status', 'waiting');
      if (error) throw error;
      return count ?? 0;
    },
  });
}

/** What she sends for an edit: the action as she wants it. */
export function shapeOf(a: Action): ActionShape {
  return {
    title: a.title.trim(),
    schedule: a.schedule,
    days: a.schedule === 'days' ? [...(a.days ?? [])].sort((x, y) => x - y) : null,
    anchor: a.anchor,
    at_time: a.anchor === 'at_time' ? a.at_time : null,
    must: a.must,
    amount: a.amount ?? 1,
    target: a.target?.trim() ? a.target.trim() : null,
  };
}

export async function requestActionChange(args: {
  spaceId: string;
  taskId: string;
  kind: ChangeKind;
  after: ActionShape | null;
  reason: string;
  photo?: File | null;
}): Promise<string> {
  const photo = args.photo ? await uploadFile({ spaceId: args.spaceId, kind: 'pause_photo', blob: args.photo }) : null;
  try {
    return await rpc<string>('request_action_change', {
      p_task: args.taskId, p_kind: args.kind, p_after: args.kind === 'edit' ? args.after : null,
      p_reason: args.reason.trim(), p_photo: photo?.id ?? null,
    });
  } catch (err) {
    // The request was refused, so its photo isn't needed (one a request does use is never discarded).
    if (photo) await rpc<null>('discard_pause_photo', { p_file: photo.id }).catch(() => undefined);
    throw err;
  }
}

export const cancelActionRequest = (id: string) => rpc<null>('cancel_action_request', { p_request: id });

export const decideActionRequest = (id: string, approve: boolean, note: string) =>
  rpc<null>('decide_action_request', { p_request: id, p_approve: approve, p_note: note.trim() || null });

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ANCHOR_WORD: Record<Anchor, string> = {
  after_fajr: 'After Fajr', morning: 'Morning', after_zuhr: 'After Dhuhr', after_asr: 'After Asr',
  after_maghrib: 'After Maghrib', after_isha: 'After Isha', evening: 'Evening', any_time: 'Any time', at_time: 'At a time',
};

/** The fields as a member reads them, in the editor's order. */
export function describe(a: ActionShape): Array<{ key: string; label: string; value: string }> {
  return [
    { key: 'title', label: 'Action', value: a.title },
    { key: 'target', label: 'Daily target', value: a.target ?? 'None' },
    {
      key: 'schedule', label: 'How often',
      value: a.schedule === 'daily' ? 'Every day' : a.schedule === 'weekdays' ? 'Weekdays' : (a.days ?? []).map((d) => WEEKDAY[d]).join(', '),
    },
    { key: 'when', label: 'When', value: a.anchor === 'at_time' && a.at_time ? `At ${a.at_time}` : ANCHOR_WORD[a.anchor] },
    { key: 'amount', label: 'Each tick adds', value: a.amount.toLocaleString('en-GB') },
    { key: 'must', label: 'MUST', value: a.must ? 'Yes' : 'No' },
  ];
}

/** Only what changes, before and after (the side-by-side she checks before sending; the admin's card). */
export function changes(before: ActionShape, after: ActionShape): Array<{ label: string; before: string; after: string }> {
  const b = describe(before);
  const a = describe(after);
  return b.flatMap((row, i) => (row.value === a[i]!.value ? [] : [{ label: row.label, before: row.value, after: a[i]!.value }]));
}

export const STATUS_WORD: Record<RequestStatus, string> = {
  waiting: 'Waiting for an admin',
  approved: 'Approved',
  not_approved: 'Not approved',
  cancelled: 'Cancelled',
};

/** "Tue 16 Mar". */
export function dayWord(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
}

const FAILURES: Record<string, string> = {
  edit_directly: 'The month-end window is open, so you can change your plan yourself now.',
  already_waiting: 'You already have a request waiting for this action.',
  no_change: 'Change something first: nothing is different yet.',
  bad_change: 'Check the action: a name of 2 to 120 letters, at least one day, a time if "At a time", and 1 to 1,000 per tick.',
  reason_too_short: `Say a little more: at least ${MIN_REASON} characters.`,
  reason_too_long: 'Keep the reason under 1,000 characters.',
  bad_photo: 'That photo didn’t upload. Try adding it again.',
  already_decided: 'That request has already been decided.',
  note_required: 'Add a note to say why it isn’t approved.',
  action_changed: 'The action has changed since this was asked, so it wasn’t applied. Choose “Don’t approve” and ask for a new request.',
  action_gone: 'That action has already ended, so there’s nothing to change.',
  not_allowed: 'Only the group’s admins can do that.',
  not_found: 'That action or request is no longer there.',
  too_large: 'That photo is over 10 MB.',
  invalid_file: 'That file can’t be used. Send a photo or a PDF.',
};

export function changeMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const key = Object.keys(FAILURES).find((k) => message.includes(k));
  return key ? (FAILURES[key] ?? '') : wentWrong(error);
}
