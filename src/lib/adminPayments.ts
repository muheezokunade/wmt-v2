import { useQuery } from '@tanstack/react-query';
import { accessToken } from './auth';
import { lastPaidAt } from './membershipWords';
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

/**
 * LAUNCH-EVENING: a second payment that came after one the owner marked paid by hand (a transfer that arrived late): most
 * likely the same money, counted twice. Its reference, or null when the first came through Paystack too.
 */
export function markedByHand(payment: AdminPayment, payments: AdminPayment[]): string | null {
  const apart = (other: AdminPayment) => Math.abs(Date.parse(other.recorded_at) - Date.parse(payment.recorded_at));
  const other = payments.filter((p) => p.id !== payment.id && p.user === payment.user && p.kind === 'membership' && p.status === 'success' && !p.duplicate)
    .sort((one, two) => apart(one) - apart(two))[0];
  return other?.manual ? other.reference : null;
}
export const sameMoney = (reference: string) => `The owner marked ${reference} paid by hand, then this came from Paystack. If it’s the same money, they’ve paid once: don’t refund it. If they really sent it twice, refund this one by hand.`;

/** LAUNCH-EVENING: a payment they started with Paystack in the last 2 days that hasn't arrived: we're still asking about it. */
export const onItsWay = (payments: AdminPayment[], now = Date.now()) => payments.find((p) => p.kind === 'membership' && p.status === 'pending' && !p.manual && Date.parse(p.recorded_at) > now - 2 * DAY_MS);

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
  for (const exit of oldExitCharges(data.exits)) {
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

// UX-ADMIN (M-61, M-62): what needs somebody, first -----------------------------------------------------------------

/** One thing to sort out: whose payment, what's wrong in a few words, and the one next step. */
export type SortItem = {
  reference: string; user: string | null; what: string; why: string; amount: string | null; at: string | null;
  /** Red: a member may be locked out, or there's a deadline. */
  urgent: boolean; action: 'member' | 'paystack';
};

/** Disputes the bank is waiting for WMT to answer. The others are with the bank, or over. */
export const isOpenDispute = (status: string) => status === 'awaiting-merchant-feedback' || status.startsWith('charge.dispute.'); // The event's name, when Paystack gives no status.
export const openDispute = (payment: AdminPayment) => payment.dispute !== null && isOpenDispute(payment.dispute);

/** Mark paid refuses a reference we already hold, whatever its status. */
const LOCKED_OUT = 'They may be without access. Mark paid won’t take this reference: check it in Paystack, then send it to the WMT team with Report a problem.';

/**
 * Everything waiting, once each, most urgent first: the nightly check with Paystack, and what the payments themselves
 * say. The check is from last night, so anything put right since then is left out.
 */
export function toSortOut(payments: AdminPayment[], report: Reconciliation | null | undefined): SortItem[] {
  const ours = new Map(payments.map((payment) => [payment.reference, payment]));
  const items = new Map<string, SortItem>();
  const add = (reference: string, item: Omit<SortItem, 'reference' | 'user' | 'amount' | 'at'> & { amount?: string | null; at?: string | null }) => {
    if (items.has(reference)) return;
    const payment = ours.get(reference);
    items.set(reference, {
      reference, user: payment?.user ?? null, ...item,
      amount: item.amount ?? (payment ? amountLabel(payment.amount, payment.currency) : null), at: item.at ?? payment?.recorded_at ?? null,
    });
  };
  const word = (status: string | null | undefined) => (status === 'success' ? 'paid' : status ?? 'no record');

  for (const item of report?.missing_in_wmt ?? []) {
    const payment = ours.get(item.reference);
    if (payment && payment.status !== 'pending') continue;
    add(item.reference, {
      what: payment ? 'Paid on Paystack, still pending here' : 'Paid on Paystack, not recorded here',
      why: payment ? LOCKED_OUT
        : 'Somebody may be without access. Find who paid in Paystack, then the owner can use Mark paid on that member.',
      amount: amountLabel(item.amount_kobo ?? 0), at: item.paid_at ?? null, urgent: true, action: 'paystack',
    });
  }
  for (const payment of payments.filter(openDispute)) add(payment.reference, {
    what: 'Dispute to answer', why: 'The bank is asking for this money back. Answer in Paystack before the deadline it gives.', urgent: true, action: 'paystack',
  });
  for (const payment of payments.filter((p) => p.after_cancel && p.refundable && !p.refund)) add(payment.reference, {
    what: 'Paid after cancelling', why: 'It didn’t restart the membership. Refund it by hand.', urgent: false, action: 'member',
  });
  for (const payment of payments.filter((p) => openDuplicate(p, payments) && !p.refund)) add(payment.reference, payment.duplicate && markedByHand(payment, payments)
    ? { what: 'Marked paid by hand, then arrived', why: sameMoney(markedByHand(payment, payments)!), urgent: false, action: 'member' }
    : payment.duplicate
    ? { what: 'Paid twice', why: 'Two checkouts were open, and this one didn’t add a month. Refund it by hand.', urgent: false, action: 'member' }
    : { what: 'May have paid twice', why: 'If so, refund one of the two.', urgent: false, action: 'member' });
  for (const item of report?.possible_duplicate ?? []) {
    const payment = ours.get(item.reference);
    if (payment && (payment.status !== 'success' || payment.refund)) continue;
    add(item.reference, {
      what: 'May have paid twice', why: `If so, refund one of the two. The other is ${item.other_reference ?? 'in their payments'}.`,
      amount: amountLabel(item.amount_kobo ?? 0), at: item.paid_at ?? null, urgent: false, action: payment?.user ? 'member' : 'paystack',
    });
  }
  for (const item of report?.status_mismatch ?? []) {
    const payment = ours.get(item.reference);
    if (payment && payment.status !== item.wmt_status) continue;
    // Paid there, but we took it as failed or given up: like a pending one, they may be locked out.
    if (item.paystack_status === 'success' && (item.wmt_status === 'failed' || item.wmt_status === 'abandoned')) {
      add(item.reference, { what: `Paid on Paystack, ${item.wmt_status} here`, why: LOCKED_OUT, urgent: true, action: 'paystack' });
      continue;
    }
    add(item.reference, {
      what: `Paystack says ${word(item.paystack_status)}, we say ${word(item.wmt_status)}`,
      why: (item.invoice_status && item.invoice_status !== 'paid' ? `Its invoice is ${item.invoice_status}. ` : '') + 'Check it in Paystack before doing anything.',
      urgent: false, action: 'paystack',
    });
  }
  for (const item of report?.missing_in_paystack ?? []) add(item.reference, {
    what: 'Recorded here, not on Paystack', why: 'Check it in Paystack before doing anything.',
    amount: amountLabel(item.amount_kobo ?? 0), at: item.paid_at ?? null, urgent: false, action: 'paystack',
  });
  for (const item of report?.amount_mismatch ?? []) add(item.reference, {
    what: 'Different amounts', why: `Paystack has ${amountLabel(item.paystack_kobo ?? 0)} and we have ${amountLabel(item.wmt_kobo ?? 0)}. Check it in Paystack before doing anything.`,
    amount: amountLabel(item.paystack_kobo ?? 0), at: item.paid_at ?? null, urgent: false, action: 'paystack',
  });
  return [...items.values()].sort((a, b) => Number(b.urgent) - Number(a.urgent));
}

/** The last paid day, as the member's own page says it ("Paid up to", lastPaidAt). Never a day that has passed while they still
 *  have access. */
export function paidTo(until: string, now = Date.now(), lock?: string): string {
  const end = Date.parse(until);
  return new Date(end > now ? Math.max(lastPaidAt(end, lock), now) : lastPaidAt(end, lock)).toISOString();
}

/** NO-EXIT-CHARGE: leaving is free. Only a charge from before that, or notes still owed, is worth showing. */
export const oldExitCharges = <T extends { amount: number; voice_notes: number }>(exits: T[]) => exits.filter((e) => e.amount > 0 || e.voice_notes > 0);

export type MemberStanding = { word: string; tone: 'bad' | 'warn' | 'ok' | 'quiet'; fact: string; rank: number };

/** A member's line in the list: the status, how it's coloured, the date that matters, and where it sorts. */
export function memberStanding(member: PaymentMember, date: (iso: string) => string, now = Date.now(), lock?: string, priced = false): MemberStanding {
  const until = member.paid_until;
  if (member.membership !== 'active') return { word: paymentLabel(member.membership), tone: 'quiet', fact: '', rank: 5 };
  switch (member.subscription) {
    case 'blocked': return { word: 'Blocked', tone: 'bad', fact: until ? `Due since ${date(until)}` : 'First payment due', rank: 0 };
    case 'past_due': return { word: 'Past due', tone: 'warn', fact: until ? `Due since ${date(until)}` : 'First payment due', rank: 1 };
    case 'cancelled': return { word: 'Cancelled', tone: 'quiet', fact: until ? `Access until ${date(paidTo(until, now, lock))}` : '', rank: 2 };
    case 'active': return { word: 'Paid', tone: 'ok', rank: 3,
      fact: until && Date.parse(until) < now && member.next_payment ? `Has until ${date(member.next_payment)} to pay` : until ? `Paid up to ${date(paidTo(until, now, lock))}` : '' };
    // ADMIN-WORDS (Reviewer, #830 29 Dec 17:52): where the group has a paid plan, nobody has no plan at all: their free days
    // start at their first tick (start_trial), so until then they haven't started. "No paid plan" read as not paying.
    case null: return { word: priced ? 'Free days not started' : 'No paid plan', tone: 'quiet', fact: '', rank: 4 };
    case 'ended': return { word: 'No paid plan', tone: 'quiet', fact: '', rank: 4 };
    default: return { word: paymentLabel(member.subscription), tone: 'quiet', fact: until ? `Paid up to ${date(paidTo(until, now, lock))}` : '', rank: 3 };
  }
}
