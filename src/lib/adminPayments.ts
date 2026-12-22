import { useQuery } from '@tanstack/react-query';
import { accessToken } from './auth';
import { supabase } from './supabase';

export type PaymentMember = {
  id: string; name: string; membership: string; subscription: string | null; paid_until: string | null; next_payment: string | null;
};
export type AdminPayment = {
  id: string; user: string | null; reference: string; amount: number; currency: string; kind: string; status: string;
  recorded_at: string; manual: boolean; refundable: boolean; refund: string | null; dispute: string | null; possible_duplicate: boolean;
  /** F18-11: paid after the member cancelled; refund it by hand. */
  after_cancel?: boolean;
  /** F18-12: the second of two checkouts open at once. It gave no month; refund it by hand. */
  duplicate?: boolean;
};
export type MembershipExit = {
  id: string; user: string; amount: number; days: number; voice_notes: number; settled_at: string | null;
  settlement: 'collected' | 'waived' | null;
};
export type AdminPayments = { members: PaymentMember[]; payments: AdminPayment[]; exits: MembershipExit[] };

export const adminPaymentsKey = (space: string, user?: string) => ['admin-payments', space, user];

export function useAdminPayments(space: string, user: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: adminPaymentsKey(space, user), enabled: enabled && Boolean(user),
    queryFn: async (): Promise<AdminPayments> => {
      const { data, error } = await supabase().rpc('admin_payment_overview', { p_space: space });
      if (error) throw error;
      return data as AdminPayments;
    },
    refetchInterval: 30_000,
  });
}

export async function writeAdminPayment(rpc: string, args: Record<string, unknown>) {
  const { error } = await supabase().rpc(rpc, args);
  if (error) throw error;
}

export async function startRefund(space: string, payment: string, reason: string) {
  const url = import.meta.env.VITE_PAYMENTS_URL as string | undefined;
  const token = url && await accessToken();
  if (!url || !token) throw new Error('refund_unavailable');
  const response = await fetch(url + '/v1/admin/refunds', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ space, payment, reason }),
  });
  const state = await response.json() as { status?: string; error?: string };
  if (!response.ok || !state.status) throw new Error(state.error ?? 'refund_unavailable');
  return state.status;
}

export function amountLabel(amount: number, currency = 'NGN') {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(amount / 100);
}

export const paymentLabel = (status: string) => ({
  success: 'Paid', reversed: 'Reversed', pending: 'Pending', failed: 'Failed', abandoned: 'Abandoned', trialing: 'Trial',
  active: 'Paid', past_due: 'Past due', blocked: 'Blocked', paused: 'Paused', ended: 'Ended', cancelled: 'Cancelled',
  reserved: 'Waiting for Paystack confirmation', processed: 'Refunded', processing: 'Refund processing',
  'needs-attention': 'Needs attention in Paystack', left: 'Left', removed: 'Removed', deactivated: 'Inactive',
}[status] ?? status);

/**
 * REFUND-UI: the payments Worker refunds test payments only (adminRefund.ts), so the refund button shows only in a build
 * on Paystack's test key. With a live key, or none, admins get the steps to refund in Paystack instead.
 */
export const usesTestPayments = (publicKey: string | undefined) => Boolean(publicKey?.startsWith('pk_test_'));

const DAY_MS = 86_400_000;

/**
 * Is this payment still a possible duplicate? The flag stays on the record for good, so it only counts
 * while both payments stand: once either one is refunded or charged back there's nothing left to do.
 */
export function openDuplicate(payment: AdminPayment, payments: AdminPayment[]): boolean {
  if (payment.duplicate) return payment.status === 'success';
  return payment.possible_duplicate && payment.status === 'success' && payments.some((other) =>
    other.id !== payment.id && other.user === payment.user && other.kind === 'membership' && other.status === 'success' && !other.duplicate
    && Date.parse(other.recorded_at) > Date.parse(payment.recorded_at) - DAY_MS);
}

export type PaymentFilter = 'all' | 'duplicates' | 'refunds' | 'disputes' | 'unpaid';

/** The payments a filter shows, newest first, as the overview returns them. */
export function filterPayments(payments: AdminPayment[], filter: PaymentFilter): AdminPayment[] {
  return payments.filter((payment) => filter === 'all'
    || (filter === 'duplicates' && openDuplicate(payment, payments))
    || (filter === 'refunds' && (payment.refund !== null || payment.status === 'reversed'))
    || (filter === 'disputes' && payment.dispute !== null)
    || (filter === 'unpaid' && ['pending', 'failed', 'abandoned'].includes(payment.status)));
}

function csvCell(value: string | number | null) {
  if (typeof value === 'number') return String(value);
  const text = value ?? '';
  const safe = /^\s*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function adminPaymentsCsv(data: AdminPayments) {
  const members = new Map(data.members.map((member) => [member.id, member]));
  const rows: (string | number | null)[][] = [[
    'Record', 'Member', 'Member ID', 'Membership status', 'Reference', 'Kind', 'Status', 'Amount (minor units)',
    'Currency', 'Date', 'Paid until', 'Next payment', 'Settlement',
    'Recorded by', 'Dispute', 'Possible duplicate', 'Paid after cancelling',
  ]];
  for (const member of data.members) rows.push([
    'Membership', member.name, member.id, member.membership, null, null, member.subscription,
    null, null, null, member.paid_until, member.next_payment, null, null, null, null, null,
  ]);
  for (const payment of data.payments) {
    const member = payment.user ? members.get(payment.user) : undefined;
    rows.push([
      'Payment', member?.name ?? null, payment.user, member?.membership ?? null, payment.reference, payment.kind,
      payment.status, payment.amount, payment.currency, payment.recorded_at, null, null, payment.refund,
      payment.manual ? 'owner' : 'paystack', payment.dispute, openDuplicate(payment, data.payments) ? 'yes' : null,
      payment.after_cancel ? 'yes' : null,
    ]);
  }
  for (const exit of data.exits) {
    const member = members.get(exit.user);
    rows.push([
      'Early-exit fee', member?.name ?? null, exit.user, member?.membership ?? null, null, null,
      exit.settled_at ? 'settled' : exit.amount ? 'open' : 'no charge', exit.amount, 'NGN', exit.settled_at,
      null, null, exit.settlement, null, null, null, null,
    ]);
  }
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

// PAY-05 (audit, 6 Dec): the nightly check with Paystack was stored but shown nowhere.
type ReportItem = {
  reference: string; amount_kobo?: number; paid_at?: string | null; paystack_kobo?: number; wmt_kobo?: number;
  // F-09: a status difference (Paystack's status, ours, and our invoice's).
  paystack_status?: string | null; wmt_status?: string; invoice_status?: string | null;
  // PAY-05: the payment this one may duplicate.
  other_reference?: string;
};
export type Reconciliation = {
  id: string; run_at: string; paystack_count: number; wmt_count: number; ok: boolean;
  missing_in_wmt: ReportItem[]; missing_in_paystack: ReportItem[]; amount_mismatch: ReportItem[];
  status_mismatch?: ReportItem[];
  possible_duplicate?: ReportItem[];
};
/** AUD-06: each Space has its own report; the database shows it only to that Space's owner and admins. */
export const reconciliationKey = (spaceId: string) => ['payment-reconciliation-latest', spaceId] as const;

export function useLatestReconciliation(spaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: reconciliationKey(spaceId), enabled,
    queryFn: async (): Promise<Reconciliation | null> => {
      const { data, error } = await supabase().from('payment_reconciliations')
        .select('id, run_at, paystack_count, wmt_count, ok, missing_in_wmt, missing_in_paystack, amount_mismatch, status_mismatch, possible_duplicate')
        .eq('space_id', spaceId)
        .order('run_at', { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      return (data as Reconciliation | null) ?? null;
    },
  });
}
