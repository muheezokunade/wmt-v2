import { useQuery } from '@tanstack/react-query';
import { peopleOrNone } from './people';
import { supabase } from './supabase';

/** DEACTIVATE (Muheez, 22 Dec): an admin deactivates a member who is taking a break, and brings them back (database: deactivate_member). */
export type Deactivation = { reason: string; deactivated_at: string; family_id: string | null; by: { first_name: string | null } | null };
export type InactiveSpace = { id: string; slug: string; name: string };

export const MIN_DEACTIVATE_REASON = 10;
export const deactivationKey = (spaceId: string, userId: string) => ['deactivation', spaceId, userId] as const;
export const inactiveSpacesKey = (userId: string) => ['my-inactive-spaces', userId] as const;

export function useDeactivation(spaceId: string, userId: string) {
  return useQuery({
    queryKey: deactivationKey(spaceId, userId),
    queryFn: async (): Promise<Deactivation | null> => {
      const { data, error } = await supabase().from('member_deactivations')
        .select('reason, deactivated_at, family_id, deactivated_by')
        .eq('space_id', spaceId).eq('user_id', userId).is('reactivated_at', null).maybeSingle();
      if (error) throw error;
      const row = data as (Omit<Deactivation, 'by'> & { deactivated_by: string | null }) | null;
      if (!row) return null;
      const by = row.deactivated_by ? (await peopleOrNone([row.deactivated_by])).get(row.deactivated_by) : undefined;
      return { reason: row.reason, deactivated_at: row.deactivated_at, family_id: row.family_id, by: by ? { first_name: by.first_name } : null };
    },
  });
}

/** NAMED-DEACTIVATE (Muheez, 2 Jan): the owner can let an admin deactivate members. Asked for an admin only; no answer means no. */
export function useCanDeactivate(spaceId: string, role: string): boolean {
  const named = useQuery({
    queryKey: ['can-deactivate', spaceId], enabled: role === 'admin', retry: false,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase().rpc('can_deactivate_members', { p_space: spaceId });
      if (error) throw error;
      return data === true;
    },
  });
  return role === 'owner' || (role === 'admin' && named.data === true);
}

/** The groups the signed-in member is deactivated in: asked only when they have no other group to open. */
export const inactiveSpacesRead = (userId: string | null) => ({
  queryKey: inactiveSpacesKey(userId ?? 'none'),
  retry: false,
  queryFn: async (): Promise<InactiveSpace[]> => {
    const { data, error } = await supabase().rpc('my_deactivated_spaces');
    if (error) throw error;
    return (data ?? []) as InactiveSpace[];
  },
});
export function useInactiveSpaces(userId: string | null, enabled: boolean) {
  return useQuery({ ...inactiveSpacesRead(userId), enabled: enabled && Boolean(userId) });
}

export async function deactivateMember(spaceId: string, userId: string, reason: string): Promise<void> {
  const { error } = await supabase().rpc('deactivate_member', { p_space: spaceId, p_user: userId, p_reason: reason.trim() });
  if (error) throw new Error(error.message);
}

export async function reactivateMember(spaceId: string, userId: string, familyId: string | null): Promise<void> {
  const { error } = await supabase().rpc('reactivate_member', { p_space: spaceId, p_user: userId, p_family: familyId });
  if (error) throw new Error(error.message);
}

const FAILURES: Record<string, string> = {
  not_allowed: 'Only the group’s owner, or an admin they choose, can do that.',
  owner_only: 'Only the group’s owner can do that for an admin.',
  yourself: 'You can’t do that to your own membership.',
  owner_not_here: 'The owner can’t be deactivated.',
  not_a_member: 'That member is no longer active in this group.',
  not_deactivated: 'That member is already active. Refresh and look again.',
  reason_too_short: `Say a little more: at least ${MIN_DEACTIVATE_REASON} characters.`,
  reason_too_long: 'Keep the reason under 500 characters.',
  payment_in_progress: 'A payment they started hasn’t arrived yet. Try again in an hour. If it’s a renewal by card, it can take until tomorrow.',
  already_leaving: 'This member has cancelled, so their access ends by itself on the date they were given.',
  family_full: 'That family is full now. Bring them back without it, then choose another.',
  family_not_found: 'That family is no longer there. Bring them back without it, then choose another.',
  space_full: 'The group is full on its current plan, so there’s no place to come back to yet.',
  space_admins_full: 'The group has as many admins as its plan allows.',
  space_plan_ended: 'The group’s plan has ended, so nobody can be added until it’s renewed.',
};
export function deactivateMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const key = Object.keys(FAILURES).find((k) => message.includes(k));
  if (key) return FAILURES[key]!;
  if (/network|fetch|timeout/i.test(message)) return 'No connection. Check your internet and try again.';
  return 'Something went wrong on our side. Please try again.';
}
