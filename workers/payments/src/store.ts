/**
 * G-05b: the merch store's money. Anyone can buy, with or without an account, so nothing here asks who they are.
 *
 *   OPTIONS/POST /v1/store/checkout   { items: [{ product_id, variant_ids, quantity }], delivery_id, buyer: { name, email, phone, address } }
 *                                     returns { access_code, order_code }
 *
 * The browser never sends a price: begin_store_order works it out, takes the stock and opens the order. An order is
 * paid only once Paystack itself says so, from the webhook or from the sweep. The database refuses new orders while the
 * platform flag merch_store is off; a payment already made is still recorded.
 */
import { allowedOrigin, cors, reply, UUID } from './checkout';
import { rpc, verify, type Env } from './backend';
import { batchSize, bounds, SUBREQUEST_BUDGET } from './limits';

/** Our references for orders. Memberships use wmt_…, so one can never be taken for the other. */
export const isStore = (reference: string): boolean => reference.startsWith('wmtstore_');

const MAX_BODY = 16 * 1024;
/** Paystack closes the payment 5 minutes before the order lets go of its stock (45 minutes, in the database). */
const CHANNELS = ['card', 'bank_transfer', 'ussd', 'bank'];
const REFUSALS: Record<string, number> = { feature_paused: 503, sold_out: 409, not_dropped: 409, bad_bag: 400, bad_buyer: 400, bad_delivery: 400 };

type Opened = { order_code: string; reference: string; amount_kobo: number; currency: string; email: string };

/** Who is asking, for the limit on how many orders one visitor can open: a keyed hash, so no address is ever stored. */
export async function visitor(request: Request, env: Env): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SUPABASE_SERVICE_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`store:${request.headers.get('CF-Connecting-IP') ?? 'unknown'}`));
  return [...new Uint8Array(mac).slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function storeCheckout(request: Request, env: Env): Promise<Response> {
  const origin = allowedOrigin(request.headers.get('Origin'), env);
  if (request.method === 'OPTIONS') return new Response(null, { status: origin ? 204 : 403, headers: cors(origin) });
  if (!origin) return reply(403, { error: 'origin_not_allowed' }, null);

  // Test keys only, until Muheez opens the store for real. Before any stock is taken.
  if (!env.PAYSTACK_SECRET_KEY.startsWith('sk_test_')) return reply(503, { error: 'test_mode_only' }, origin);

  const raw = await request.text();
  if (raw.length > MAX_BODY) return reply(413, { error: 'too_large' }, origin);
  let body: { items?: unknown; delivery_id?: unknown; buyer?: unknown };
  try { body = JSON.parse(raw) as typeof body; } catch { return reply(400, { error: 'bad_bag' }, origin); }
  if (!body || typeof body !== 'object' || !Array.isArray(body.items)) return reply(400, { error: 'bad_bag' }, origin);
  if (typeof body.delivery_id !== 'string' || !UUID.test(body.delivery_id)) return reply(400, { error: 'bad_delivery' }, origin);

  let order: Opened;
  try {
    order = await rpc<Opened>(env, 'begin_store_order', { p_items: body.items, p_delivery: body.delivery_id, p_buyer: body.buyer ?? {}, p_visitor: await visitor(request, env) });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message.includes('HTTP 429')) return reply(429, { error: 'slow_down' }, origin);
    const known = Object.keys(REFUSALS).find((name) => message.includes(name));
    return reply(known ? REFUSALS[known]! : 502, { error: known ?? 'server' }, origin);
  }

  const started = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' },
    // Paystack needs the email. The name, phone and address stay with us.
    body: JSON.stringify({ email: order.email, amount: String(order.amount_kobo), currency: order.currency, reference: order.reference, channels: CHANNELS, metadata: { kind: 'store', order_code: order.order_code } }),
  }).catch(() => null);
  const answer = started ? ((await started.json().catch(() => ({}))) as { status?: boolean; data?: { access_code?: string } }) : {};
  const access = started?.ok && answer.status ? answer.data?.access_code : undefined;
  if (!access) {
    // A refusal means no payment exists. After no answer at all one might, so the order waits for the sweep to ask.
    if (started) await rpc(env, 'drop_store_order', { p_reference: order.reference }).catch(() => undefined);
    return reply(502, { error: 'paystack_unavailable' }, origin);
  }
  return reply(200, { access_code: access, order_code: order.order_code }, origin);
}

export const storePaid = (env: Env, reference: string, verified: Record<string, unknown>) =>
  rpc<string>(env, 'apply_store_payment', {
    p_reference: reference,
    // Only what the check needs: no card or customer details go into our database.
    p_verified: { status: verified.status, reference: verified.reference, amount: verified.amount, currency: verified.currency, id: verified.id, paid_at: verified.paid_at },
  });

export const storeReversed = (env: Env, reference: string, kind: 'refund' | 'chargeback') =>
  rpc<string>(env, 'apply_store_reversal', { p_reference: reference, p_kind: kind });

/** How many orders fit in a sweep after the memberships' own, inside Workers Free's 50 requests a run. 0: none this time. */
export const storeRoom = (env: Env): number => Math.max(0, Math.floor((SUBREQUEST_BUDGET - 2 - bounds('sweep').perItem * batchSize('sweep', env, () => undefined) - 2) / 2));

/** Each night: store payments Paystack has that no order shows as paid. Asks about a few and returns how many are still unexplained. */
export async function storeMissing(env: Env, references: string[]): Promise<number> {
  if (!references.length) return 0;
  const missing = (await rpc<string[]>(env, 'store_payments_missing', { p_references: references })) ?? [];
  let left = missing.length;
  for (const reference of missing.slice(0, 5)) {
    const verified = await verify(env, reference).catch(() => null);
    if (verified?.status === 'success' && /^(applied|paid_sold_out|already)$/.test(await storePaid(env, reference, verified).catch(() => ''))) left -= 1;
  }
  return left;
}

/** Orders nobody has paid for yet: ask Paystack about each, then let go of the ones that ran out. At most 2 + 2 × limit requests. */
export async function sweepStore(env: Env, limit: number): Promise<{ asked: number; paid: number; released: number }> {
  if (limit < 1) return { asked: 0, paid: 0, released: 0 };
  const due = (await rpc<Array<{ reference: string }>>(env, 'claim_store_orders', { p_limit: limit })) ?? [];
  let paid = 0;
  for (const { reference } of due) {
    const verified = await verify(env, reference).catch(() => null);
    if (verified?.status === 'success' && /^(applied|paid_sold_out)$/.test(await storePaid(env, reference, verified).catch(() => ''))) paid += 1;
  }
  return { asked: due.length, paid, released: (await rpc<number>(env, 'tidy_store_orders', {})) ?? 0 };
}
