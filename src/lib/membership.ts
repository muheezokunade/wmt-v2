import type { Read } from './loaded';
import { useQuery } from '@tanstack/react-query';
import { accessToken, freshAccessToken } from './auth';
import { supabase } from './supabase';

/**
 * PAY-02: join and pay. The payments Worker starts the payment (it holds the Paystack secret key);
 * Paystack Popup takes the card, transfer or USSD; the membership starts only when the verified
 * webhook arrives (PAY-03), so after Popup says "done" the app waits for the database to agree.
 */

export type Subscription = {
  id: string;
  status: 'trialing' | 'active' | 'past_due' | 'blocked' | 'paused' | 'cancelled' | 'ended';
  trial_ends_at: string | null;
  current_period_end: string | null;
  next_charge_at: string | null;
  /** PAY-04: a missed renewal's grace ends here (day 5); then ticking is blocked. */
  grace_ends_at?: string | null;
  /** MT-05: here before the Space had a price, and deciding. Free until trial_ends_at. Missing on a database without it. */
  under_notice?: boolean;
  /** REFUND-TOLD: unpaid because this much was refunded in full. Missing on a database without it. */
  refunded_kobo?: number | null;
  /** NEWCOMERS (891000): the free days start on this day, later than the first tick (a practice tick before the first
   *  counted day). Null otherwise; missing on a database without it. */
  free_from?: string | null;
};
export type Plan = { amount_kobo: number; currency: string; interval_months: number; trial_days: number };
export type Card = {
  card_brand: string | null; last4: string | null; channel: string;
  id?: string; exp_month?: number | null; exp_year?: number | null;
};
export type PaymentRow = {
  id: string; amount_kobo: number; currency: string; paid_at: string | null; channel: string | null;
  reference?: string; kind?: 'membership' | 'early_exit' | 'other';
  /** 'reversed' here is always a refund: a bank's chargeback isn't listed. */
  status?: 'success' | 'reversed';
};
export type Membership = {
  subscription: Subscription | null; plan: Plan | null; card: Card | null; payments: PaymentRow[];
  /** NO-FEE (930000): the owner has made this membership free. She stays an ordinary member. Missing on a database without it. */
  noFee?: boolean;
  /** They had a membership here that has ended: there's no second free trial. */
  ended?: boolean;
  /** FREE-DAYS: before their first check-in, when their free days would end if they started today. */
  freeUntil?: string | null;
  /** PAY-WRONG: a payment they started in the last day that hasn't arrived: perhaps a transfer on its way. */
  waiting?: { reference: string; created_at: string } | null;
  /** PAY-WRONG: the saved card is the one the last renewal was refused on. */
  refused?: boolean;
  /** PAY-WRONG: payments that arrived beside another for the same month, which admins see flagged. */
  twice?: string[];
};

export const membershipKey = (spaceId: string, userId: string) => ['membership', spaceId, userId] as const;

/** Where a membership stands: all Today needs. */
export type MembershipNow = Omit<Membership, 'payments' | 'ended' | 'freeUntil' | 'waiting' | 'refused' | 'twice'>;

export async function fetchMembershipNow(spaceId: string, userId: string): Promise<MembershipNow> {
  const db = supabase();
  const [sub, plan, card] = await Promise.all([
    db.from('subscriptions')
      // '*': under_notice only exists once its migration is on the database, and a build ahead of it must still load.
      .select('*')
      // PAY-06: a cancelled membership still runs to its period end, so it is shown; an ended one isn't.
      .eq('space_id', spaceId).eq('user_id', userId).neq('status', 'ended')
      .order('created_at', { ascending: false }).limit(1).maybeSingle(),
    db.from('member_plans').select('amount_kobo, currency, interval_months, trial_days')
      .eq('space_id', spaceId).eq('active', true).order('created_at').limit(1).maybeSingle(),
    // By person, like every other read here.
    db.from('payment_methods').select('id, card_brand, last4, channel, exp_month, exp_year, customer:billing_customers!inner(user_id)')
      .eq('customer.user_id', userId).eq('space_id', spaceId).eq('is_default', true).is('disabled_at', null).limit(1).maybeSingle(),
  ]);
  for (const r of [sub, plan, card]) if (r.error) throw r.error;
  return {
    subscription: (sub.data as Subscription | null) ?? null,
    plan: (plan.data as Plan | null) ?? null,
    card: (card.data as Card | null) ?? null,
  };
}

/** With her last payments, for You › Membership. */
export async function fetchMembership(spaceId: string, userId: string): Promise<Membership> {
  const db = supabase();
  const [now, payments, ended, open, failed] = await Promise.all([
    fetchMembershipNow(spaceId, userId),
    db.from('payments').select('id, amount_kobo, currency, paid_at, channel, reference, kind, status')
      .eq('space_id', spaceId).eq('user_id', userId).or('status.eq.success,and(status.eq.reversed,gateway_response.like.refund:*)')
      .order('paid_at', { ascending: false }).limit(12),
    db.from('subscriptions').select('id').eq('space_id', spaceId).eq('user_id', userId).eq('status', 'ended').limit(1),
    // Not a card renewal (wmt_r…): nobody has to do anything about those.
    db.from('payments').select('reference, created_at').eq('space_id', spaceId).eq('user_id', userId).eq('status', 'pending')
      .eq('kind', 'membership').not('reference', 'like', 'wmt_r%').gt('created_at', new Date(Date.now() - 86_400_000).toISOString())
      .order('created_at', { ascending: false }).limit(1),
    db.from('payments').select('payment_method_id').eq('space_id', spaceId).eq('user_id', userId).eq('status', 'failed')
      .eq('kind', 'membership').order('created_at', { ascending: false }).limit(1),
  ]);
  for (const r of [payments, ended, open, failed]) if (r.error) throw r.error;
  // Before the first check-in only. A database without this yet, or a slip, just leaves the line out.
  const [free, twice, fee] = await Promise.all([
    now.subscription ? null : db.rpc('my_free_days', { p_space: spaceId }),
    (payments.data?.length ?? 0) > 1 ? db.rpc('my_double_payments', { p_space: spaceId }) : null,
    // NO-FEE: asked of the server, not worked out from the role. Without a subscription only (making it free ends it).
    now.subscription ? null : fetchFeeStatus(spaceId),
  ]);
  return {
    ...now, payments: (payments.data as PaymentRow[] | null) ?? [], ended: Boolean(ended.data?.length),
    waiting: (open.data as Membership['waiting'][] | null)?.[0] ?? null,
    twice: twice && !twice.error ? (twice.data as string[] | null) ?? [] : [],
    refused: Boolean(now.card?.id && failed.data?.[0]?.payment_method_id === now.card.id),
    freeUntil: free && !free.error ? (free.data as string | null) : null,
    noFee: fee === 'no_fee',
  };
}

/** NO-FEE (930000): why she pays no fee, if she doesn't: 'staff' (owner or admin), 'no_fee' (the owner made it free), or null.
 * A database without the function says null: the page is as it was. Any other failure throws (Reviewer, #830 08:42): on a bad
 * line a member made free must never be shown ₦5,000 and Pay, so Membership says it couldn't load and You claims nothing. */
export async function fetchFeeStatus(spaceId: string): Promise<'staff' | 'no_fee' | null> {
  const { data, error, status } = await supabase().rpc('my_fee_status', { p_space: spaceId });
  if (error) {
    const code = (error as { code?: string }).code ?? '';
    if (code === 'PGRST202' || code === '42883' || status === 404) return null;
    throw error;
  }
  return (data as { why?: 'staff' | 'no_fee' | null } | null)?.why ?? null;
}

export function useFeeStatus(spaceId: string, userId: string | null, enabled = true) {
  return useQuery({ queryKey: ['fee-status', spaceId, userId ?? 'none'], queryFn: () => fetchFeeStatus(spaceId), enabled: Boolean(userId) && enabled });
}

export function useMembership(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: membershipKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId),
    queryFn: () => fetchMembership(spaceId, userId as string),
  });
}

/**
 * TODAY-FAST: the same without the payment history, for Today. If You › Membership has read (or just changed) it since,
 * that copy is the newer one and wins, so Today never says "renew" to someone who has just paid.
 */
export function useMembershipNow(spaceId: string, userId: string | null, enabled = true): MembershipNow | undefined {
  return useMembershipNowRead(spaceId, userId, enabled).data;
}

/** B-01: the same read, with whether it failed, so Today can say it couldn't load rather than show nothing. */
export function useMembershipNowRead(spaceId: string, userId: string | null, enabled = true): { data: MembershipNow | undefined; read: Read } {
  const key = membershipKey(spaceId, userId ?? 'none');
  const full = useQuery({ queryKey: key, enabled: false, queryFn: () => fetchMembership(spaceId, userId as string) });
  const now = useQuery({
    queryKey: [...key, 'now'],
    enabled: Boolean(userId) && enabled && !(full.data && Date.now() - full.dataUpdatedAt < 60_000),
    queryFn: () => fetchMembershipNow(spaceId, userId as string),
  });
  const data = full.data && full.dataUpdatedAt >= now.dataUpdatedAt ? full.data : now.data;
  return { data, read: { data, isError: now.isError, fetchStatus: now.fetchStatus, refetch: now.refetch } };
}

// Cancelling (PAY-06, NO-EXIT-CHARGE) --------------------------------------------------------------

/** Leaving now: when access ends. It costs nothing (Muheez, 22 Dec): fee, amount and voice notes are always 0. */
export type ExitQuote = {
  /** FREE-DAYS: active in the free days means they have already paid for the month after them. */
  status?: string;
  in_trial: boolean;
  access_until: string;
  days_remaining: number;
  fee_kobo: number;
  amount_kobo: number;
  voice_notes: number;
  /** PLANS-01: the length of their plan. */
  plan_months?: number;
};

export async function fetchExitQuote(spaceId: string): Promise<ExitQuote | null> {
  const { data, error } = await supabase().rpc('membership_exit_quote', { p_space: spaceId });
  if (error) throw error;
  return (data as ExitQuote | null) ?? null;
}

export type CancelFailure = 'quote_changed' | 'not_cancellable' | 'nothing_to_cancel' | 'payment_in_progress' | 'other';

/** Cancels, owing `expectedKobo` (0): refused if the database's amount is anything else. */
export async function cancelMembership(spaceId: string, expectedKobo: number): Promise<ExitQuote> {
  const { data, error } = await supabase().rpc('cancel_membership', { p_space: spaceId, p_expected_kobo: expectedKobo });
  if (error) {
    const known: CancelFailure[] = ['quote_changed', 'not_cancellable', 'nothing_to_cancel', 'payment_in_progress'];
    const reason = known.find((k) => error.message?.includes(k)) ?? 'other';
    throw Object.assign(new Error(reason), { reason });
  }
  return data as ExitQuote;
}

/** "₦5,000" */
export function naira(kobo: number): string {
  const cents = kobo % 100 ? 2 : 0;
  return `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: cents, maximumFractionDigits: cents })}`;
}

/** Paid up for more than a week ahead: nothing to pay now (the Worker refuses too). */
export function paidUp(sub: Subscription | null, now = Date.now()): boolean {
  return Boolean(sub && sub.status === 'active' && sub.current_period_end && Date.parse(sub.current_period_end) > now + 7 * 86_400_000);
}

// Starting a payment ---------------------------------------------------------------------------

const paymentsUrl = import.meta.env.VITE_PAYMENTS_URL as string | undefined;
export const isPaymentsConfigured = Boolean(paymentsUrl);

export type CheckoutFailure = 'unavailable' | 'not_signed_in' | 'not_allowed' | 'already_paid' | 'exempt' | 'paused' | 'checkout_open' | 'renewal_pending' | 'leaving' | 'plan' | 'network' | 'server';
export class CheckoutError extends Error {
  readonly reason: CheckoutFailure;
  constructor(reason: CheckoutFailure) {
    super(reason);
    this.reason = reason;
    this.name = 'CheckoutError';
  }
}

/** Asks the payments Worker to start a membership payment; returns Paystack's access code. */
/** PAY-06 part 2 (Dec-54): Change card, a ₦50 card payment that saves the new card for renewals. */
export function startCardUpdate(spaceId: string, fetcher: typeof fetch = fetch) {
  return startCheckout(spaceId, fetcher, '/v1/card/update');
}

/** PLANS-01: `plan` is the 3, 6 or 12-month plan she chose for her first payment; without it she pays her own plan. */
export async function startCheckout(spaceId: string, fetcher: typeof fetch = fetch, path = '/v1/checkout', plan?: string): Promise<{ access_code: string; reference: string }> {
  if (!paymentsUrl) throw new CheckoutError('unavailable');
  const token = await accessToken();
  if (!token) throw new CheckoutError('not_signed_in');
  const query = `space=${encodeURIComponent(spaceId)}${plan ? `&plan=${encodeURIComponent(plan)}` : ''}`;
  const call = (bearer: string) => fetcher(`${paymentsUrl}${path}?${query}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${bearer}` },
  });
  let response: Response;
  try {
    response = await call(token);
    // Bug 3: a stored sign-in can be refused (expired while the phone slept); refresh it once and retry.
    if (response.status === 401) {
      const fresh = await freshAccessToken();
      if (fresh && fresh !== token) response = await call(fresh);
    }
  } catch {
    throw new CheckoutError('network');
  }
  if (response.ok) return (await response.json()) as { access_code: string; reference: string };
  const body = (await response.json().catch(() => ({}))) as { error?: string; auth_status?: number };
  // Auth refused the Worker's own key (401) or couldn't be reached (0): our problem, not the member's sign-in.
  if (response.status === 401 && (body.auth_status === 401 || body.auth_status === 0)) throw new CheckoutError('server');
  if (response.status === 401) throw new CheckoutError('not_signed_in');
  if (response.status === 403) throw new CheckoutError('not_allowed');
  if (body.error === 'already_paid') throw new CheckoutError('already_paid');
  if (body.error === 'exempt') throw new CheckoutError('exempt');
  // A-05: a checkout is still opening (a double tap or a second tab), or a card renewal is being charged.
  if (body.error === 'checkout_open') throw new CheckoutError('checkout_open');
  if (body.error === 'renewal_pending') throw new CheckoutError('renewal_pending');
  // MONEY-AFTER-STOPPING: cancelled, with days left (an old tab; the page itself hides Pay).
  if (body.error === 'already_leaving') throw new CheckoutError('leaving');
  if (body.error === 'no_membership') throw new CheckoutError('not_allowed');
  // F-13: the team has paused checkouts (public.feature_flags).
  if (body.error === 'feature_paused') throw new CheckoutError('paused');
  // PLANS-01: the plan can't be chosen now (switched off, not this Space's, or after her first payment).
  if (body.error === 'plans_off' || body.error === 'bad_plan' || body.error === 'plan_change_at_renewal') throw new CheckoutError('plan');
  throw new CheckoutError('server');
}

/**
 * PAY-08: verify on return. After Popup says paid, the Worker checks with Paystack and applies the
 * payment at once (the webhook would get there too, a little later). Never throws: the wait that
 * follows covers every case.
 */
export async function verifyPayment(reference: string, fetcher: typeof fetch = fetch): Promise<string> {
  if (!paymentsUrl) return 'unavailable';
  try {
    const token = await accessToken();
    if (!token) return 'not_signed_in';
    const call = (bearer: string) => fetcher(`${paymentsUrl}/v1/payments/verify?reference=${encodeURIComponent(reference)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bearer}` },
    });
    let response = await call(token);
    if (response.status === 401) {
      const fresh = await freshAccessToken();
      if (fresh && fresh !== token) response = await call(fresh);
    }
    const body = (await response.json().catch(() => ({}))) as { status?: string; error?: string };
    return body.status ?? body.error ?? 'error';
  } catch {
    return 'network';
  }
}

type PaystackPopup = {
  resumeTransaction: (
    accessCode: string,
    callbacks: { onSuccess?: (t: { reference: string }) => void; onCancel?: () => void; onError?: (e: unknown) => void },
  ) => void;
};
type PaystackGlobal = { new (): PaystackPopup };

const POPUP_SCRIPT = 'https://js.paystack.co/v2/inline.js';
let loading: Promise<PaystackGlobal> | null = null;

/** Loads Paystack's Popup script once, only when someone pays. */
function loadPopup(): Promise<PaystackGlobal> {
  const ready = (window as unknown as { PaystackPop?: PaystackGlobal }).PaystackPop;
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise<PaystackGlobal>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = POPUP_SCRIPT;
    script.async = true;
    script.onload = () => {
      const pop = (window as unknown as { PaystackPop?: PaystackGlobal }).PaystackPop;
      if (pop) resolve(pop);
      else reject(new Error('popup_missing'));
    };
    script.onerror = () => {
      loading = null;
      reject(new Error('popup_failed'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** Opens Popup on the started transaction. 'paid' only means Paystack says so; the webhook decides. */
export async function openPopup(accessCode: string): Promise<'paid' | 'closed'> {
  const Pop = await loadPopup();
  return new Promise((resolve, reject) => {
    new Pop().resumeTransaction(accessCode, {
      onSuccess: () => resolve('paid'),
      onCancel: () => resolve('closed'),
      onError: (e) => reject(e instanceof Error ? e : new Error('popup_error')),
    });
  });
}

/** After Popup: waits (up to about a minute) until the verified webhook has made the membership active. */
export async function waitForActive(
  read: () => Promise<Membership>,
  periodEndBefore: string | null,
  { tries = 30, everyMs = 2000 }: { tries?: number; everyMs?: number } = {},
): Promise<Membership | null> {
  for (let i = 0; i < tries; i += 1) {
    const m = await read().catch(() => null);
    const sub = m?.subscription;
    if (sub?.status === 'active' && sub.current_period_end && sub.current_period_end !== periodEndBefore) return m;
    await new Promise((r) => setTimeout(r, everyMs));
  }
  return null;
}

// PLANS-01: 3, 6 and 12-month plans (switched off: long_plans) ------------------------------------------------

export type PlanOption = { id: string; months: number; amount_kobo: number; currency: string };
/** The plans she can choose, hers, and the one she moves to at her next payment. */
export type PlanChoices = { on: boolean; plans: PlanOption[]; mine: PlanOption | null; next: PlanOption | null; first_payment: boolean };

export const planChoicesKey = (spaceId: string, userId: string) => ['plan-choices', spaceId, userId] as const;

export async function fetchPlanChoices(spaceId: string): Promise<PlanChoices> {
  const { data, error } = await supabase().rpc('membership_plans', { p_space: spaceId });
  if (error) throw error;
  return data as PlanChoices;
}

/** Off (or on any error) it is as if longer plans didn't exist: the page stays as it was. */
export function usePlanChoices(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: planChoicesKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId),
    queryFn: async () => {
      try { return await fetchPlanChoices(spaceId); } catch { return { on: false, plans: [], mine: null, next: null, first_payment: false } satisfies PlanChoices; }
    },
  });
}

export type NextPlanFailure = 'not_longer' | 'no_next_payment' | 'payment_in_progress' | 'other';

/** Moves her to a longer plan from her next payment, or (null) keeps her plan. Nothing is charged now. */
export async function chooseNextPlan(spaceId: string, planId: string | null): Promise<void> {
  const { error } = await supabase().rpc('choose_next_plan', { p_space: spaceId, p_plan: planId });
  if (error) {
    const known: NextPlanFailure[] = ['not_longer', 'no_next_payment', 'payment_in_progress'];
    const reason = known.find((k) => error.message?.includes(k)) ?? 'other';
    throw Object.assign(new Error(reason), { reason });
  }
}

/** "Monthly", "3 months", "12 months". */
export function planName(months: number): string {
  return months === 1 ? 'Monthly' : `${months} months`;
}

/** What a plan costs a month, rounded to the naira: N50,000 over 12 months is N4,167. */
export function perMonthKobo(plan: Pick<PlanOption, 'months' | 'amount_kobo'>): number {
  return Math.round(plan.amount_kobo / plan.months / 100) * 100;
}

/** Against paying monthly for the same months: "Save 10%", the same way on every plan (N-98). Null when it saves nothing. */
export function planSaving(plan: Pick<PlanOption, 'months' | 'amount_kobo'>, monthlyKobo: number): string | null {
  const full = monthlyKobo * plan.months;
  if (plan.months === 1 || monthlyKobo <= 0 || plan.amount_kobo >= full) return null;
  return `Save ${Math.round((1 - plan.amount_kobo / full) * 100)}%`;
}

export type PlanPrice = { months: number; amount_kobo: number | null };
export type PlanChange = { at: string; actor_name: string; months: number; from_kobo: number | null; to_kobo: number | null; currency: string };

/** The owner sets the 3, 6 and 12-month prices (null takes a plan off). */
export async function saveMemberPlans(spaceId: string, plans: PlanPrice[]): Promise<void> {
  const { error } = await supabase().rpc('save_member_plans', { p_space: spaceId, p_plans: plans });
  if (error) throw Object.assign(new Error(error.message), { reason: ['bad_price', 'owner_required', 'no_monthly_plan'].find((k) => error.message?.includes(k)) ?? 'other' });
}

export async function fetchPlanHistory(spaceId: string): Promise<PlanChange[]> {
  const { data, error } = await supabase().rpc('member_plan_history', { p_space: spaceId });
  if (error) throw error;
  return (data as PlanChange[] | null) ?? [];
}

// In this file rather than its own (#908's size, 27 Dec): Today already loads it, so the words cost no extra file.
/** FEE-DEADLINE (Reviewer, #830 25 Dec): a deadline always comes with its hour, in the member's zone: "11pm on Wednesday 6 January". */
export function deadlineWords(at: string | number | Date, timeZone = 'Africa/Lagos') {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, weekday: 'long', day: 'numeric', month: 'long', timeZone })
    .formatToParts(new Date(at)).map((p) => [p.type, p.value]));
  const hour = `${Number(parts.hour)}${parts.minute === '00' ? '' : `:${parts.minute}`}${String(parts.dayPeriod).toLowerCase().replace(/[^apm]/g, '')}`;
  return `${hour} on ${parts.weekday} ${parts.day} ${parts.month}`;
}
