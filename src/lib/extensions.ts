import { useQuery } from '@tanstack/react-query';
import { loadPeople } from './people';
import { supabase } from './supabase';

/**
 * D-20 Extensions (Dec-52): a member asks for more time on an open donation or a membership renewal,
 * before the deadline; only the Space owner approves (with any new date) or declines.
 */
export type ExtensionKind = 'donation' | 'renewal';
/** 'closed': nobody answered, because the proof was sent, the renewal paid or the membership cancelled first. */
export type ExtensionStatus = 'pending' | 'approved' | 'declined' | 'expired' | 'closed';
export type ExtensionRequest = {
  id: string;
  kind: ExtensionKind;
  reason: string;
  deadline: string;
  status: ExtensionStatus;
  new_due_at: string | null;
  note: string | null;
  created_at: string;
  decided_at: string | null;
};
export type SpaceExtension = ExtensionRequest & { user_id: string; member: { first_name: string | null; time_zone: string | null } | null };

const COLUMNS = 'id, kind, reason, deadline, status, new_due_at, note, created_at, decided_at';

export const myExtensionKey = (target: string) => ['my-extension', target] as const;
export const spaceExtensionsKey = (spaceId: string) => ['admin-extensions', spaceId] as const;

/** The member's latest request on one donation or renewal, if any. */
export function useMyExtension(kind: ExtensionKind, target: string | undefined) {
  return useQuery({
    queryKey: myExtensionKey(target ?? 'none'),
    enabled: Boolean(target),
    // While it waits, the owner's answer shows without reopening the screen.
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 60_000 : false),
    queryFn: async (): Promise<ExtensionRequest | null> => {
      const { data, error } = await supabase().from('extension_requests').select(COLUMNS)
        .eq(kind === 'donation' ? 'miss_item_id' : 'subscription_id', target!)
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      return (data as ExtensionRequest | null) ?? null;
    },
  });
}

/** Open requests first, then the last 30 days' decisions (owner and admins). */
export function useSpaceExtensions(spaceId: string) {
  return useQuery({
    queryKey: spaceExtensionsKey(spaceId),
    refetchInterval: 60_000,
    queryFn: async (): Promise<SpaceExtension[]> => {
      const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const { data, error } = await supabase().from('extension_requests')
        .select(`${COLUMNS}, user_id`)
        .eq('space_id', spaceId).or(`status.eq.pending,created_at.gte.${since}`)
        .order('created_at', { ascending: false });
      if (error) throw error;
      const found = (data ?? []) as unknown as Array<Omit<SpaceExtension, 'member'>>;
      const people = await loadPeople(found.map((r) => r.user_id));
      const rows = found.map((r): SpaceExtension => ({ ...r, member: people.get(r.user_id) ?? null }));
      return [...rows.filter((r) => r.status === 'pending'), ...rows.filter((r) => r.status !== 'pending')];
    },
  });
}

export async function requestExtension(kind: ExtensionKind, target: string, reason: string): Promise<string> {
  const { data, error } = await supabase().rpc('request_extension', { p_kind: kind, p_id: target, p_reason: reason });
  if (error) throw error;
  return data as string;
}

export async function decideExtension(id: string, approve: boolean, newDate?: string, note?: string) {
  const { error } = await supabase().rpc('decide_extension', {
    p_request: id, p_approve: approve, p_new_date: approve ? newDate ?? null : null, p_note: note?.trim() || null,
  });
  if (error) throw error;
}

const MESSAGES: Record<string, string> = {
  too_late: 'The deadline has passed, so it can no longer be extended.',
  already_asked: 'You’ve already asked. The owner will answer before the deadline.',
  reason_required: 'Write a short reason first.',
  reason_too_long: 'Keep the reason under 500 characters.',
  not_open: 'This has already been dealt with.',
  not_extendable: 'Voice notes can’t be extended.',
  owner_only: 'Only the group owner can decide.',
  already_decided: 'This request has already been answered.',
  date_required: 'Pick the new date first.',
  date_too_early: 'Pick a date after the current deadline.',
  note_too_long: 'Keep the note under 500 characters.',
};

export function extensionMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : '';
  const key = Object.keys(MESSAGES).find((k) => text.includes(k));
  return key ? MESSAGES[key]! : 'Something went wrong. Please try again.';
}
