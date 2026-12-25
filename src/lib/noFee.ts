import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

/**
 * NO-FEE (Muheez, 25 Dec; update 870000): a few members never pay a membership fee, and get no admin right for it. Only the
 * owner sets it or undoes it, on the member's sheet, with a short private reason. Admins see "No fee" and nothing else.
 */

/** What the owner reads before changing it. Amounts in kobo; dates are ISO days in the group's zone. */
export type NoFeeDetail = {
  on: boolean;
  /** When it was set, and why (the owner's own words). */
  since: string | null;
  reason: string | null;
  /** Time she has already paid for, which turning it on doesn't refund. */
  paid_until: string | null;
  /** Turning it on: an open request for more time closes; ticking paused for an unpaid fee starts again. */
  open_request: boolean;
  fee_block: boolean;
  /** Undoing it: the fee starts that day, due that day, with the usual 5 days to pay. */
  starts_on: string;
  amount_kobo: number | null;
  grace_until: string;
};

export const noFeeKey = (spaceId: string, userId: string) => ['no-fee', spaceId, userId] as const;

export async function fetchNoFee(spaceId: string, userId: string): Promise<NoFeeDetail> {
  const { data, error } = await supabase().rpc('fee_free_detail', { p_space: spaceId, p_user: userId });
  if (error) throw error;
  return data as NoFeeDetail;
}

export function useNoFee(spaceId: string, userId: string, enabled: boolean) {
  return useQuery({ queryKey: noFeeKey(spaceId, userId), queryFn: () => fetchNoFee(spaceId, userId), enabled });
}

export async function setNoFee(spaceId: string, userId: string, on: boolean, reason: string): Promise<void> {
  const { error } = await supabase().rpc('set_fee_free', { p_space: spaceId, p_user: userId, p_on: on, p_reason: reason });
  if (error) throw error;
}

export function noFeeMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String((error as { message?: unknown } | null)?.message ?? error ?? '');
  if (message.includes('owner_required') || message.includes('not_allowed')) return 'Only the group’s owner can change this.';
  if (message.includes('aal2_required')) return 'Confirm it’s you with your authenticator app first, then try again.';
  if (message.includes('reason_needed')) return 'Add a short reason. Only you can read it.';
  if (message.includes('not_a_member')) return 'That member is no longer in this group.';
  if (message.includes('staff')) return 'Owners and admins already have no fee.';
  // Reviewer, #830 08:42: a card renewal can take a day to confirm, a payment she started an hour.
  if (message.includes('renewal_pending')) return 'A payment from this member is still being confirmed. Try again later today.';
  if (message.includes('payment_pending')) return 'A payment from this member is still being confirmed. Try again in an hour.';
  if (/network|fetch|timeout/i.test(message)) return 'No connection. Check your internet and try again.';
  return 'Something went wrong on our side. Nothing was changed. Please try again.';
}
