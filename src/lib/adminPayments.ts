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
  'needs-attention': 'Needs attention in Paystack', left: 'Left', removed: 'Removed',
}[status] ?? status);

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
  ]];
  for (const member of data.members) rows.push([
    'Membership', member.name, member.id, member.membership, null, null, member.subscription,
    null, null, null, member.paid_until, member.next_payment, null,
  ]);
  for (const payment of data.payments) {
    const member = payment.user ? members.get(payment.user) : undefined;
    rows.push([
      'Payment', member?.name ?? null, payment.user, member?.membership ?? null, payment.reference, payment.kind,
      payment.status, payment.amount, payment.currency, payment.recorded_at, null, null, payment.refund,
    ]);
  }
  for (const exit of data.exits) {
    const member = members.get(exit.user);
    rows.push([
      'Early-exit fee', member?.name ?? null, exit.user, member?.membership ?? null, null, null,
      exit.settled_at ? 'settled' : exit.amount ? 'open' : 'no charge', exit.amount, 'NGN', exit.settled_at,
      null, null, exit.settlement,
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
export const reconciliationKey = ['payment-reconciliation-latest'] as const;

export function useLatestReconciliation(enabled: boolean) {
  return useQuery({
    queryKey: reconciliationKey, enabled,
    queryFn: async (): Promise<Reconciliation | null> => {
      const { data, error } = await supabase().from('payment_reconciliations')
        .select('id, run_at, paystack_count, wmt_count, ok, missing_in_wmt, missing_in_paystack, amount_mismatch, status_mismatch, possible_duplicate')
        .order('run_at', { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      return (data as Reconciliation | null) ?? null;
    },
  });
}
