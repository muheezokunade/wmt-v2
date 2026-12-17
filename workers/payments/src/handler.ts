/**
 * The payments Worker (PAY-02, PAY-03; 01 Engineering Design 8.3). It holds the Paystack secret
 * key and the Supabase service key; the browser never sees either.
 *
 *   POST /v1/paystack/webhook   Paystack's webhook: refuse a body over 64 KB, check the signature
 *                               (Paystack-Signature with the whsec_ signing secret; X-Paystack-
 *                               Signature with the secret key only while the new header is absent;
 *                               unsigned requests are never stored), store the event once, reply
 *                               200 at once, then verify the transaction with Paystack and apply it.
 *   POST /v1/checkout?space=…   PAY-02: start a membership payment for the signed-in member and
 *                               return the access code for Paystack Popup (checkout.ts).
 *   POST /v1/payments/verify?reference=…   PAY-08: when Popup says paid, verify with Paystack and
 *                               apply it now, so the member doesn't wait for the webhook.
 *   POST /v1/store/checkout     G-05b: start a merch store order; no sign-in (store.ts).
 *   GET  /v1/health
 *   scheduled (every 5 min)     retries events whose verify failed for a passing reason
 *                               (due_webhook_retries: after 5 minutes, up to 5 attempts).
 */
import { checkout, verifyReturn } from './checkout';
import { adminRefund, refundProgress } from './adminRefund';
import { isStore, storeCheckout, storePaid, storeReversed } from './store';
import { batchSize, logJob, type PaymentsJobName } from './limits';

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_KEY: string;
  PAYSTACK_SECRET_KEY: string;
  /** The webhook signing secret (whsec_…), for the Paystack-Signature header. */
  PAYSTACK_WEBHOOK_SECRET?: string;
  /** PAY-02: comma-separated exact origins allowed to start a payment (the app). */
  ALLOWED_ORIGINS?: string;
  /** "true" on staging only: also allow pull request previews (https://<branch>.wmt-v2.pages.dev). */
  ALLOW_PREVIEW_ORIGINS?: string;
  /** AP-08 (#296): claim sizes per run, bounded by limits.ts (unset: the default). */
  RETRIES_BATCH_SIZE?: string;
  RENEWALS_BATCH_SIZE?: string;
  SWEEP_BATCH_SIZE?: string;
}

export type Deps = {
  /** Work to finish after the response (ctx.waitUntil in the Worker). */
  later: (work: Promise<unknown>) => void;
};

const enc = new TextEncoder();

export async function hmacSha512Hex(secret: string, body: string | Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  const data = typeof body === 'string' ? enc.encode(body) : body;
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, data));
  return [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Paystack-Signature may be at most this far from our clock, either way (Paystack's docs). */
export const SIGNATURE_TOLERANCE_S = 300;

/**
 * Checks `Paystack-Signature: t=<unix>,v1=<key id>:<hex>[,v1=…]`: HMAC-SHA512 over `t`, `.` and
 * the raw body, keyed with the whole whsec_ secret; any v1 may match (two while a secret rotates);
 * a t more than 5 minutes from now is refused so an old webhook can't be replayed.
 */
export async function verifyPaystackSignature(raw: Uint8Array, header: string, secret: string, nowS: number): Promise<boolean> {
  let t: number | null = null;
  const sigs: string[] = [];
  for (const part of header.split(',')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (key === 't') {
      if (t !== null || !/^[0-9]+$/.test(value)) return false;
      t = Number(value);
    } else if (key === 'v1') {
      const j = value.indexOf(':');
      if (j !== -1) sigs.push(value.slice(j + 1));
    }
  }
  if (t === null || sigs.length === 0 || Math.abs(nowS - t) > SIGNATURE_TOLERANCE_S) return false;
  const prefix = enc.encode(`${t}.`);
  const signed = new Uint8Array(prefix.length + raw.length);
  signed.set(prefix);
  signed.set(raw, prefix.length);
  const expected = await hmacSha512Hex(secret, signed);
  let ok = false;
  for (const sig of sigs) if (/^[0-9a-f]{128}$/.test(sig) && sameText(expected, sig)) ok = true;
  return ok;
}

/** Same length and same characters, without stopping early. */
export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export function serviceHeaders(key: string): Record<string, string> {
  return key.startsWith('sb_')
    ? { apikey: key, 'Content-Type': 'application/json' }
    : { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
}

export async function rpc<T>(env: Env, name: string, args: Record<string, unknown>): Promise<T> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: serviceHeaders(env.SUPABASE_SERVICE_KEY),
    body: JSON.stringify(args),
  });
  if (!response.ok) {
    // PostgREST's message carries our exception name (not_allowed, already_paid, …).
    const detail = await response.text().catch(() => '');
    throw new Error(`${name}: HTTP ${response.status} ${detail.slice(0, 200)}`);
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** Asks Paystack for the transaction itself (never trust the webhook body alone). */
export async function verify(env: Env, reference: string): Promise<Record<string, unknown> | null> {
  const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}` },
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { status?: boolean; data?: Record<string, unknown> };
  return body.status ? (body.data ?? null) : null;
}

/** The transaction a refund or dispute event is about (their payloads differ from a charge's). */
export function transactionReference(data: Record<string, unknown>): string | null {
  const tx = data.transaction as { reference?: unknown } | undefined;
  const ref = data.transaction_reference ?? tx?.reference ?? data.reference;
  return typeof ref === 'string' && ref ? ref : null;
}

/**
 * Processes a stored event. charge.success is verified and applied. PAY-08: a processed refund,
 * or a dispute the merchant lost, is applied once Paystack shows the transaction reversed (never on
 * the webhook body alone); an opened dispute is recorded for admins. Others are noted.
 */
export async function process(env: Env, eventId: string, event: string, data: Record<string, unknown>): Promise<string> {
  let result = 'ignored';
  try {
    if (event === 'charge.success' && typeof data.reference === 'string') {
      const verified = await verify(env, data.reference);
      result = !verified ? 'verify_failed' : isStore(data.reference) ? await storePaid(env, data.reference, verified)
        : await rpc<string>(env, 'apply_payment_success', { p_reference: data.reference, p_verified: verified });
    } else if (event === 'refund.processed' || event === 'charge.dispute.resolve') {
      const ref = transactionReference(data);
      const lost = event === 'refund.processed' || /accepted|lost|refund/i.test(String(data.resolution ?? ''));
      if (!ref) {
        result = 'unknown';
      } else if (!lost) {
        result = await rpc<string>(env, isStore(ref) ? 'note_store_dispute' : 'record_payment_dispute', {
          p_reference: ref, [isStore(ref) ? 'p_note' : 'p_status']: `resolved: ${String(data.resolution ?? data.status ?? '')}` });
      } else {
        const verified = await verify(env, ref);
        result = !verified
          ? 'verify_failed'
          : verified.status !== 'reversed'
            ? 'not_reversed'
            : isStore(ref) ? await storeReversed(env, ref, event === 'refund.processed' ? 'refund' : 'chargeback')
            : await rpc<string>(env, 'apply_payment_reversal', {
                p_reference: ref,
                p_kind: event === 'refund.processed' ? 'refund' : 'chargeback',
                p_amount_kobo: Number(data.amount ?? data.refund_amount ?? 0) || 0,
                p_refund_id: typeof data.id === 'number' ? data.id : null,
              });
      }
    } else if (['refund.pending', 'refund.processing', 'refund.needs-attention', 'refund.failed'].includes(event)) {
      result = await refundProgress(env, event.slice('refund.'.length), data);
    } else if (event === 'charge.dispute.create' || event === 'charge.dispute.remind') {
      const ref = transactionReference(data);
      result = !ref ? 'unknown' : isStore(ref) ? await rpc<string>(env, 'note_store_dispute', { p_reference: ref, p_note: String(data.status ?? event) })
        : await rpc<string>(env, 'record_payment_dispute', { p_reference: ref, p_status: String(data.status ?? event) });
    }
  } catch (err) {
    result = err instanceof Error ? err.message.slice(0, 200) : 'failed';
  }
  await rpc(env, 'mark_webhook_event', { p_id: eventId, p_result: result });
  return result;
}

export const MAX_BODY = 64 * 1024;

async function webhook(request: Request, env: Env, deps: Deps): Promise<Response> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return json(413, { error: 'too_large' });
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_BODY) return json(413, { error: 'too_large' });
  const raw = new TextDecoder().decode(bytes);
  // The signing secret's header decides when both are there; the deprecated one only until it comes.
  const header = request.headers.get('paystack-signature');
  let signed: boolean;
  if (header && env.PAYSTACK_WEBHOOK_SECRET) {
    signed = await verifyPaystackSignature(bytes, header, env.PAYSTACK_WEBHOOK_SECRET, Math.floor(Date.now() / 1000));
  } else {
    const signature = request.headers.get('x-paystack-signature') ?? '';
    signed = sameText(await hmacSha512Hex(env.PAYSTACK_SECRET_KEY, bytes), signature.toLowerCase());
  }
  // Unsigned: refused and never stored, so a stranger can't fill the table.
  if (!signed) {
    console.warn('paystack webhook: bad signature');
    return json(401, { error: 'bad_signature' });
  }

  let body: { event?: string; data?: Record<string, unknown> };
  try {
    body = JSON.parse(raw) as typeof body;
  } catch {
    return json(400, { error: 'bad_body' });
  }
  const event = body.event ?? 'unknown';
  const data = body.data ?? {};
  // Charges keep their key as before; a refund or dispute is keyed by its transaction and its own id.
  const key = /^(refund|charge\.dispute)\./.test(event)
    ? `${event}:${transactionReference(data) ?? ''}:${String(data.id ?? data.refund_reference ?? '')}`
    : `${event}:${String(data.reference ?? data.id ?? '')}`;

  const [stored] = await rpc<Array<{ id: string; is_new: boolean; process: boolean }>>(env, 'record_webhook_event', {
    p_event: event, p_key: key, p_signature_ok: true, p_payload: body,
  });
  // New, or a replay of one whose earlier attempt didn't finish (a failed verify is retried).
  if (stored?.process) deps.later(process(env, stored.id, event, data));
  return json(200, { received: true, replay: !stored?.is_new });
}

/** The sweep: re-verifies charge.success events whose last attempt didn't finish. */
export async function retryDue(env: Env): Promise<string[]> {
  const started = Date.now();
  const limit = batchSize('retries', env);
  const queueAge = await queueAgeOf(env, 'retries');
  const due = await rpc<Array<{ id: string; event: string; payload: { data?: Record<string, unknown> } }>>(env, 'due_webhook_retries', { p_limit: limit });
  const results: string[] = [];
  for (const item of due ?? []) results.push(await process(env, item.id, item.event, item.payload?.data ?? {}));
  logJob({ job: 'retries', limit, claimed: due?.length ?? 0, queue_age_s: queueAge, ms: Date.now() - started });
  return results;
}

/** AP-08: seconds the oldest due item of a job has waited (null when none, or if the read fails). */
export function queueAgeOf(env: Env, job: PaymentsJobName): Promise<number | null> {
  return rpc<number | null>(env, 'payment_queue_age', { p_job: job }).then((age) => (typeof age === 'number' ? age : null), () => null);
}

/**
 * Bug 3 (6 Dec): proves the Worker's own Supabase key works, without a member: the database accepts
 * it (service role), and Auth accepts it as an apikey (a made-up user token is then refused with
 * 403, not 401 "Invalid API key"). Booleans only; the deploy's smoke step calls this.
 */
async function health(env: Env): Promise<{ ok: true; key_set: boolean; paystack_key_set: boolean; service_key: boolean; auth_key: boolean }> {
  const key_set = Boolean(env.SUPABASE_SERVICE_KEY);
  const paystack_key_set = Boolean(env.PAYSTACK_SECRET_KEY);
  if (!key_set) return { ok: true, key_set, paystack_key_set, service_key: false, auth_key: false };
  const [db, auth] = await Promise.all([
    fetch(`${env.SUPABASE_URL}/rest/v1/`, { headers: serviceHeaders(env.SUPABASE_SERVICE_KEY) }).catch(() => null),
    fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: { ...serviceHeaders(env.SUPABASE_SERVICE_KEY), Authorization: 'Bearer health-check-not-a-token' },
    }).catch(() => null),
  ]);
  return { ok: true, key_set, paystack_key_set, service_key: db?.status === 200, auth_key: auth?.status === 403 };
}

export async function handle(request: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === '/v1/health' && request.method === 'GET') return json(200, await health(env));
  if (url.pathname === '/v1/paystack/webhook' && request.method === 'POST') return webhook(request, env, deps);
  if (url.pathname === '/v1/checkout' && (request.method === 'POST' || request.method === 'OPTIONS')) return checkout(request, url, env);
  if (url.pathname === '/v1/card/update' && (request.method === 'POST' || request.method === 'OPTIONS')) return checkout(request, url, env, 'card');
  if (url.pathname === '/v1/payments/verify' && (request.method === 'POST' || request.method === 'OPTIONS')) return verifyReturn(request, url, env);
  if (url.pathname === '/v1/store/checkout' && (request.method === 'POST' || request.method === 'OPTIONS')) return storeCheckout(request, env);
  if (url.pathname === '/v1/admin/refunds' && (request.method === 'POST' || request.method === 'OPTIONS')) return adminRefund(request, env);
  return json(404, { error: 'not_found' });
}

/**
 * PAY-08 (audit, 6 Dec): every minute, pending payments started 2 to 30 minutes ago are verified with
 * Paystack and the paid ones applied, so a lost webhook or a closed tab doesn't leave a paid member
 * without access. Returns how many were applied.
 *
 * AP-08 (#297): claim_pending_payments hands out the oldest first and leases each for 2 minutes, so
 * overlapping runs never verify the same payment, and one whose run died is claimed again later.
 */
export async function sweepPending(env: Env): Promise<number> {
  const started = Date.now();
  const limit = batchSize('sweep', env);
  const queueAge = await queueAgeOf(env, 'sweep');
  const due = await rpc<Array<{ reference: string }>>(env, 'claim_pending_payments', { p_limit: limit });
  let applied = 0;
  for (const { reference } of due ?? []) {
    const verified = await verify(env, reference).catch(() => null);
    if (verified?.status !== 'success') continue;
    const result = await rpc<string>(env, 'apply_payment_success', { p_reference: reference, p_verified: verified }).catch(() => null);
    if (result) applied += 1;
  }
  logJob({ job: 'sweep', limit, claimed: due?.length ?? 0, queue_age_s: queueAge, ms: Date.now() - started });
  return applied;
}
