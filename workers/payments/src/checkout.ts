/**
 * PAY-02: join and pay (07 C19, 01 Engineering Design 8.3).
 *
 *   OPTIONS/POST /v1/checkout?space=<id>   with the member's sign-in token (Authorization: Bearer).
 *
 * Checks the token with Supabase Auth, opens an invoice and a pending payment with our reference
 * (begin_membership_payment, service role only), asks Paystack to initialize the transaction, and
 * returns its access code for Paystack Popup in the app. Nothing is granted here: the membership
 * starts only when the verified webhook applies the payment. The secret key never leaves the Worker.
 */
import { isSpaceOrigin } from '../../shared/spaceHost';
import type { Env } from './backend';
import { rpc, serviceHeaders, verify } from './backend';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PREVIEW_ORIGIN = /^https:\/\/[a-z0-9-]+\.wmt-v2\.pages\.dev$/;
/** Ways to pay in Popup: card first (it renews, PAY-04); transfer and USSD payers get a renew link. */
const CHANNELS = ['card', 'bank_transfer', 'ussd', 'bank'];

export function allowedOrigin(origin: string | null, env: Env): string | null {
  if (!origin) return null;
  const listed = (env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
  if (listed.includes(origin)) return origin;
  if (env.ALLOW_SPACE_ORIGINS === 'true' && isSpaceOrigin(origin)) return origin;
  return env.ALLOW_PREVIEW_ORIGINS === 'true' && PREVIEW_ORIGIN.test(origin) ? origin : null;
}

export function cors(origin: string | null): Record<string, string> {
  return origin
    ? {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
      }
    : { Vary: 'Origin' };
}

export function reply(status: number, body: unknown, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(origin) },
  });
}

export type AuthCheck =
  | { user: { id: string; email: string }; status: number; code: string }
  | { user: null; status: number; code: string };

/**
 * Who the token belongs to, from Supabase Auth itself (never trust a token we haven't checked).
 * On a refusal, Auth's status and error code (fixed words such as bad_jwt) are kept for the reply
 * and the log (Bug 3, 6 Dec): 403 means the member's token was refused, 401 our own key.
 */
export async function checkUser(env: Env, token: string): Promise<AuthCheck> {
  // Bug 3 (6 Dec): with no service key the old code threw here and the catch turned it into a 401.
  if (!env.SUPABASE_SERVICE_KEY) return { user: null, status: 0, code: 'worker_key_missing' };
  const response = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { ...serviceHeaders(env.SUPABASE_SERVICE_KEY), Authorization: `Bearer ${token}` },
  }).catch(() => null);
  if (!response) return { user: null, status: 0, code: 'unreachable' };
  const body = (await response.json().catch(() => ({}))) as { id?: string; email?: string; error_code?: unknown; msg?: unknown };
  if (response.ok && body.id) return { user: { id: body.id, email: body.email ?? '' }, status: response.status, code: '' };
  const code = typeof body.error_code === 'string' ? body.error_code
    : typeof body.msg === 'string' && /invalid api key/i.test(body.msg) ? 'invalid_api_key' : '';
  return { user: null, status: response.status, code: code.replace(/[^a-z_]/g, '').slice(0, 40) };
}

export async function signedInUser(env: Env, token: string): Promise<{ id: string; email: string } | null> {
  return (await checkUser(env, token)).user;
}

/** 401 not_signed_in, saying which side Auth refused. Never includes the token. */
export function notSignedIn(check: AuthCheck, path: string, origin: string | null): Response {
  console.error(JSON.stringify({ event: 'auth_refused', path, auth_status: check.status, auth_code: check.code }));
  return reply(401, { error: 'not_signed_in', auth_status: check.status, auth_code: check.code }, origin);
}

/** A-05: `access_code` and `reused` come back when the member's open checkout is reused. */
type Started = { payment_id: string; reference: string; amount_kobo: number; currency: string; access_code?: string; reused?: boolean };

/**
 * PAY-06 part 2 (Dec-54): 'card' is Change card: a ₦50 card-only payment that saves the new card, which
 * then becomes the one renewals use (the database does that once the payment is verified).
 */
export async function checkout(request: Request, url: URL, env: Env, purpose: 'membership' | 'card' = 'membership'): Promise<Response> {
  const origin = allowedOrigin(request.headers.get('Origin'), env);
  if (request.method === 'OPTIONS') return new Response(null, { status: origin ? 204 : 403, headers: cors(origin) });
  if (!origin) return reply(403, { error: 'origin_not_allowed' }, null);

  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) return reply(401, { error: 'not_signed_in' }, origin);
  const space = url.searchParams.get('space') ?? '';
  if (!UUID.test(space)) return reply(400, { error: 'bad_space' }, origin);
  // PLANS-01: the plan she chose for her first payment (3, 6 or 12 months). The database checks it is this Space's
  // and that longer plans are switched on; without it she pays her own plan, as before.
  const plan = purpose === 'membership' ? url.searchParams.get('plan') : null;
  if (plan !== null && !UUID.test(plan)) return reply(400, { error: 'bad_plan' }, origin);

  const check = await checkUser(env, token);
  if (!check.user) return notSignedIn(check, purpose === 'card' ? '/v1/card/update' : '/v1/checkout', origin);
  const user = check.user;
  if (!user.email) return reply(400, { error: 'no_email' }, origin);

  let started: Started;
  try {
    started = await rpc<Started>(env, purpose === 'card' ? 'begin_card_update' : 'begin_membership_payment',
      { p_space: space, p_user: user.id, p_email: user.email, ...(plan ? { p_plan: plan } : {}) });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    // A-05: checkout_open (one is still opening) and renewal_pending (a card renewal is being charged).
    // PLANS-01: plans_off, bad_plan and plan_change_at_renewal (a plan chosen after her first payment).
    const known = ['not_allowed', 'already_paid', 'no_plan', 'exempt', 'no_membership', 'feature_paused', 'checkout_open', 'renewal_pending',
      'plans_off', 'bad_plan', 'plan_change_at_renewal', 'already_leaving'].find((k) => message.includes(k));
    // F-13: feature_paused means a switch in public.feature_flags has paused checkouts.
    return reply(known === 'not_allowed' ? 403 : known === 'feature_paused' ? 503 : known ? 409 : 502, { error: known ?? 'database_error' }, origin);
  }

  // A-05: the member's open checkout, reused: open the same Paystack transaction again, never a second.
  if (started.reused && started.access_code) {
    return reply(200, { access_code: started.access_code, reference: started.reference, amount_kobo: started.amount_kobo, currency: started.currency }, origin);
  }

  const init = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: user.email,
      amount: String(started.amount_kobo),
      currency: started.currency,
      reference: started.reference,
      // A card change must be a card; a membership payment may be any channel.
      channels: purpose === 'card' ? ['card'] : CHANNELS,
      metadata: { payment_id: started.payment_id, space_id: space, user_id: user.id, kind: purpose === 'card' ? 'card_update' : 'membership' },
    }),
  }).catch(() => null);
  const body = init ? ((await init.json().catch(() => ({}))) as { status?: boolean; data?: { access_code?: string } }) : {};
  const accessCode = init?.ok && body.status ? body.data?.access_code : undefined;
  if (!accessCode) {
    await rpc(env, 'abandon_payment', { p_reference: started.reference, p_reason: `initialize: HTTP ${init?.status ?? 'network'}` }).catch(() => undefined);
    return reply(502, { error: 'paystack_unavailable' }, origin);
  }
  // A-05: keep the access code so a second tap reopens this transaction. If saving fails, the next
  // tap within two minutes is refused (checkout_open) and a later one replaces it: never two.
  if (purpose === 'membership') {
    await rpc(env, 'save_checkout_access', { p_reference: started.reference, p_access_code: accessCode }).catch(() => undefined);
  }
  return reply(200, { access_code: accessCode, reference: started.reference, amount_kobo: started.amount_kobo, currency: started.currency }, origin);
}

/**
 * PAY-08: verify on return. When Paystack Popup says the payment went through, the app asks here:
 * the Worker checks the member's sign-in, that the payment is theirs, asks Paystack for the
 * transaction itself (never trusting the browser) and applies it with apply_payment_success,
 * the same function the webhook uses, so a webhook arriving later finds it 'already' applied.
 *   200 { status: 'applied' | 'already' | 'pending' | 'mismatch' | ... }
 */
export async function verifyReturn(request: Request, url: URL, env: Env): Promise<Response> {
  const origin = allowedOrigin(request.headers.get('Origin'), env);
  if (request.method === 'OPTIONS') return new Response(null, { status: origin ? 204 : 403, headers: cors(origin) });
  if (!origin) return reply(403, { error: 'origin_not_allowed' }, null);

  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) return reply(401, { error: 'not_signed_in' }, origin);
  const reference = url.searchParams.get('reference') ?? '';
  if (!/^wmt_[a-z0-9]{8,40}$/.test(reference)) return reply(400, { error: 'bad_reference' }, origin);

  const check = await checkUser(env, token);
  if (!check.user) return notSignedIn(check, '/v1/payments/verify', origin);
  const user = check.user;

  // F-11: count this verify before asking Paystack; past the member's hourly limit answer 429. Any
  // other failure here (say the limit isn't in the database yet) doesn't block a real payment.
  const limited = await rpc(env, 'payment_verify_hit', { p_user: user.id }).then(() => false, (e: unknown) => String(e).includes('HTTP 429'));
  if (limited) return reply(429, { error: 'slow_down' }, origin);

  // Only the member's own payment.
  const found = await fetch(`${env.SUPABASE_URL}/rest/v1/payments?reference=eq.${encodeURIComponent(reference)}&select=user_id,status`, {
    headers: serviceHeaders(env.SUPABASE_SERVICE_KEY),
  }).catch(() => null);
  const rows = found?.ok ? ((await found.json()) as Array<{ user_id: string; status: string }>) : null;
  if (!rows) return reply(502, { error: 'database_error' }, origin);
  const payment = rows[0];
  if (!payment || payment.user_id !== user.id) return reply(404, { error: 'not_found' }, origin);
  if (payment.status === 'success') return reply(200, { status: 'already' }, origin);

  const verified = await verify(env, reference).catch(() => null);
  // Not paid (yet) at Paystack: the webhook or the sweep settles it.
  if (!verified || verified.status !== 'success') return reply(200, { status: 'pending' }, origin);
  try {
    const result = await rpc<string>(env, 'apply_payment_success', { p_reference: reference, p_verified: verified });
    return reply(200, { status: result }, origin);
  } catch {
    return reply(502, { error: 'database_error' }, origin);
  }
}
