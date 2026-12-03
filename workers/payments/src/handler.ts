/**
 * The payments Worker (PAY-02, PAY-03; 01 Engineering Design 8.3). It holds the Paystack secret
 * key and the Supabase service key; the browser never sees either.
 *
 *   POST /v1/paystack/webhook   Paystack's webhook: check the signature (HMAC-SHA512 of the raw
 *                               body with the secret key), store the event once, reply 200 at
 *                               once, then verify the transaction with Paystack and apply it.
 *   GET  /v1/health
 */
export interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_KEY: string;
  PAYSTACK_SECRET_KEY: string;
}

export type Deps = {
  /** Work to finish after the response (ctx.waitUntil in the Worker). */
  later: (work: Promise<unknown>) => void;
};

const enc = new TextEncoder();

export async function hmacSha512Hex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(body)));
  return [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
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

function serviceHeaders(key: string): Record<string, string> {
  return key.startsWith('sb_')
    ? { apikey: key, 'Content-Type': 'application/json' }
    : { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
}

async function rpc<T>(env: Env, name: string, args: Record<string, unknown>): Promise<T> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: serviceHeaders(env.SUPABASE_SERVICE_KEY),
    body: JSON.stringify(args),
  });
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** Asks Paystack for the transaction itself (never trust the webhook body alone). */
async function verify(env: Env, reference: string): Promise<Record<string, unknown> | null> {
  const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}` },
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { status?: boolean; data?: Record<string, unknown> };
  return body.status ? (body.data ?? null) : null;
}

/** Processes a stored event: charge.success is verified and applied; others are noted. */
export async function process(env: Env, eventId: string, event: string, data: Record<string, unknown>): Promise<string> {
  let result = 'ignored';
  try {
    if (event === 'charge.success' && typeof data.reference === 'string') {
      const verified = await verify(env, data.reference);
      result = verified ? await rpc<string>(env, 'apply_payment_success', { p_reference: data.reference, p_verified: verified }) : 'verify_failed';
    }
  } catch (err) {
    result = err instanceof Error ? err.message.slice(0, 200) : 'failed';
  }
  await rpc(env, 'mark_webhook_event', { p_id: eventId, p_result: result });
  return result;
}

async function webhook(request: Request, env: Env, deps: Deps): Promise<Response> {
  const raw = await request.text();
  const signature = request.headers.get('x-paystack-signature') ?? '';
  const expected = await hmacSha512Hex(env.PAYSTACK_SECRET_KEY, raw);
  const signed = sameText(expected, signature.toLowerCase());

  let body: { event?: string; data?: Record<string, unknown> };
  try {
    body = JSON.parse(raw) as typeof body;
  } catch {
    return json(400, { error: 'bad_body' });
  }
  const event = body.event ?? 'unknown';
  const data = body.data ?? {};
  const key = `${event}:${String(data.reference ?? data.id ?? '')}`;

  // Stored even when unsigned (for the audit), but only signed events are processed.
  const [stored] = await rpc<Array<{ id: string; is_new: boolean }>>(env, 'record_webhook_event', {
    p_event: event, p_key: signed ? key : `unsigned:${key}:${Date.now()}`, p_signature_ok: signed, p_payload: body,
  });
  if (!signed) return json(401, { error: 'bad_signature' });
  if (stored && stored.is_new) deps.later(process(env, stored.id, event, data));
  return json(200, { received: true, replay: !stored?.is_new });
}

export async function handle(request: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === '/v1/health' && request.method === 'GET') return json(200, { ok: true });
  if (url.pathname === '/v1/paystack/webhook' && request.method === 'POST') return webhook(request, env, deps);
  return json(404, { error: 'not_found' });
}
