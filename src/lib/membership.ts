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
  price_notice?: boolean;
};
export type Plan = { amount_kobo: number; currency: string; interval_months: number; trial_days: number };
export type Card = { card_brand: string | null; last4: string | null; channel: string };
export type PaymentRow = { id: string; amount_kobo: number; currency: string; paid_at: string | null; channel: string | null };
export type Membership = { subscription: Subscription | null; plan: Plan | null; card: Card | null; payments: PaymentRow[] };

export const membershipKey = (spaceId: string, userId: string) => ['membership', spaceId, userId] as const;

export async function fetchMembership(spaceId: string, userId: string): Promise<Membership> {
  const db = supabase();
  const [sub, plan, card, payments] = await Promise.all([
    db.from('subscriptions')
      // '*': price_notice only exists once its migration is on the database, and a build ahead of it must still load.
      .select('*')
      // PAY-06: a cancelled membership still runs to its period end, so it is shown; an ended one isn't.
      .eq('space_id', spaceId).eq('user_id', userId).neq('status', 'ended')
      .order('created_at', { ascending: false }).limit(1).maybeSingle(),
    db.from('member_plans').select('amount_kobo, currency, interval_months, trial_days')
      .eq('space_id', spaceId).eq('active', true).order('created_at').limit(1).maybeSingle(),
    db.from('payment_methods').select('card_brand, last4, channel')
      .eq('space_id', spaceId).eq('is_default', true).is('disabled_at', null).limit(1).maybeSingle(),
    db.from('payments').select('id, amount_kobo, currency, paid_at, channel')
      .eq('space_id', spaceId).eq('user_id', userId).eq('status', 'success')
      .order('paid_at', { ascending: false }).limit(12),
  ]);
  for (const r of [sub, plan, card, payments]) if (r.error) throw r.error;
  return {
    subscription: (sub.data as Subscription | null) ?? null,
    plan: (plan.data as Plan | null) ?? null,
    card: (card.data as Card | null) ?? null,
    payments: (payments.data as PaymentRow[] | null) ?? [],
  };
}

export function useMembership(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: membershipKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId),
    queryFn: () => fetchMembership(spaceId, userId as string),
  });
}

// Cancelling (PAY-06, DEC-23) ------------------------------------------------------------------

/** What leaving now costs: the fee for each day left in the period, and a buddy voice note for each. */
export type ExitQuote = {
  in_trial: boolean;
  access_until: string;
  days_remaining: number;
  fee_kobo: number;
  amount_kobo: number;
  voice_notes: number;
};

export async function fetchExitQuote(spaceId: string): Promise<ExitQuote | null> {
  const { data, error } = await supabase().rpc('membership_exit_quote', { p_space: spaceId });
  if (error) throw error;
  return (data as ExitQuote | null) ?? null;
}

export type CancelFailure = 'quote_changed' | 'not_cancellable' | 'nothing_to_cancel' | 'payment_in_progress' | 'other';

/** Cancels with the charge the member was shown; refused if it has changed since. */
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

export type CheckoutFailure = 'unavailable' | 'not_signed_in' | 'not_allowed' | 'already_paid' | 'exempt' | 'paused' | 'checkout_open' | 'renewal_pending' | 'network' | 'server';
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

export async function startCheckout(spaceId: string, fetcher: typeof fetch = fetch, path = '/v1/checkout'): Promise<{ access_code: string; reference: string }> {
  if (!paymentsUrl) throw new CheckoutError('unavailable');
  const token = await accessToken();
  if (!token) throw new CheckoutError('not_signed_in');
  const call = (bearer: string) => fetcher(`${paymentsUrl}${path}?space=${encodeURIComponent(spaceId)}`, {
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
  if (body.error === 'no_membership') throw new CheckoutError('not_allowed');
  // F-13: the team has paused checkouts (public.feature_flags).
  if (body.error === 'feature_paused') throw new CheckoutError('paused');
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
