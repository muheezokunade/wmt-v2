import { REQUEST_BUDGET, run, type Env, type Push, type RunResult } from './sender';
import { DRILL_TOTAL, drillMessages, fanOut, type SalahQueueEnv } from './salahQueue';

/**
 * Workers Free limits both CPU and outside requests. Each invocation sends to at
 * most three devices. One scheduled run and three extra runs can therefore reach
 * 12 single-device members per tick. Even if all calls share a 50-request limit,
 * 4 × (claim + 3 pushes + report) + 3 bindings + 21 email + 1 receipt = 45,
 * the salah queue's count (salahQueue.ts, 1) and the prayer times after it (prayerTimes.ts: ask + 1 place + save) = 49.
 * Claims use row locks and leases. A failed binding leaves the next batch queued.
 */
export const PUSHES_PER_RUN = 3;
const CLAIM_AND_REPORT = 2;
const CPU_BUDGET = PUSHES_PER_RUN + CLAIM_AND_REPORT;
export const EXTRA_RUNS = 3;
export const DRAIN_PATH = '/v1/drain';

export type SelfBinding = { fetch(request: Request): Promise<Response> };
export type DrainEnv = Env & SalahQueueEnv & { NOTIFY_SELF?: SelfBinding; SENTRY_ENVIRONMENT?: string; DRILL_SINK_ORIGIN?: string; DRILL_SINK?: SelfBinding };
type Log = Pick<Console, 'log' | 'error'>;

const encoder = new TextEncoder();

/** Proof that a drain request comes from this Worker: a hash of the service key, never the key itself. */
export async function drainToken(serviceKey: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(`wmt-notify-drain:${serviceKey}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The one outside request a run keeps back to start the next run (a service binding call counts as one). */
export const nextRunReserve = (env: DrainEnv, hop: number): number => (env.NOTIFY_SELF && hop < EXTRA_RUNS ? 1 : 0);

const summary = (label: string, r: RunResult) =>
  `${label}: ${r.mode}, ${r.claimed} claimed, ${r.sent} sent, ${r.failed} failed, ${r.gone} devices gone${r.full ? ', full' : ''}`;

/** Start extra run `hop` and wait for it and the runs it starts. Never throws: a failed extra run only logs. */
export async function startExtraRun(env: DrainEnv, hop: number, log: Log = console): Promise<void> {
  if (!env.NOTIFY_SELF || !Number.isInteger(hop) || hop < 1 || hop > EXTRA_RUNS) return;
  try {
    const response = await env.NOTIFY_SELF.fetch(new Request(`https://wmt-notify${DRAIN_PATH}`, {
      method: 'POST',
      headers: { 'x-notify-drain': await drainToken(env.SUPABASE_SERVICE_KEY), 'x-notify-hop': String(hop) },
    }));
    if (!response.ok) log.error(`notify extra run ${hop}: HTTP ${response.status}`);
  } catch (err) {
    log.error(`notify extra run ${hop}: ${err instanceof Error ? err.message : 'failed'}`);
  }
}

/**
 * The cron's minute: one run, then the email run (D-08), then extra runs if the claim came back full.
 * emailRequests is the room kept for the email run (0 when email is off).
 */
export async function everyMinute(env: DrainEnv, push: Push, emailRequests: number, email: () => Promise<unknown>, log: Log = console): Promise<RunResult> {
  let result: RunResult;
  // SALAH-QUEUE: with salah alerts due, queued runs take them, and this run takes the other notices first. No queue, or
  // an error from it: exactly as before.
  const queued = await fanOut(env, log);
  try {
    result = await run(env, push, Math.min(CPU_BUDGET, REQUEST_BUDGET - 1 - emailRequests - nextRunReserve(env, 0) - (env.SALAH_RUNS ? 1 : 0)),
      undefined, queued > 0);
    log.log(summary('notify', result));
  } finally {
    await email();
  }
  if (result.full) await startExtraRun(env, 1, log);
  return result;
}

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** POST /v1/drain: extra run `hop`. Only this Worker can call it: the token is derived from its service key. */
export async function handleDrain(request: Request, env: DrainEnv, push: Push, log: Log = console): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'POST only' }, 405);
  const token = request.headers.get('x-notify-drain') ?? '';
  if (!env.SUPABASE_SERVICE_KEY || !sameText(token, await drainToken(env.SUPABASE_SERVICE_KEY))) return json({ error: 'forbidden' }, 403);
  const hop = Number(request.headers.get('x-notify-hop'));
  if (!Number.isInteger(hop) || hop < 1 || hop > EXTRA_RUNS) return json({ error: 'bad run number' }, 400);
  let result: RunResult;
  try {
    const path = new URL(request.url).pathname;
    if (path.startsWith('/v1/drill/')) {
      if (env.SENTRY_ENVIRONMENT !== 'staging') return json({ error: 'staging only' }, 403);
      return await drillBatch(request, path, env, hop, push);
    }
    // An old drill client must never claim from the staging notification queue.
    if (env.SENTRY_ENVIRONMENT === 'staging') return json({ error: 'tagged drill required' }, 403);
    result = await run(env, push, Math.min(CPU_BUDGET, REQUEST_BUDGET - nextRunReserve(env, hop)));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'failed';
    log.error(`notify extra run ${hop}: ${message}`);
    return json({ error: message }, 500);
  }
  log.log(summary(`notify extra run ${hop}`, result));
  if (result.full) await startExtraRun(env, hop + 1, log);
  return json(result, 200);
}

// Each runner-owned queue sends one disjoint slice per minute. Only keys, bounds and
// the run identity travel over the wire. No caller-supplied endpoint or payload.
async function drillBatch(request: Request, path: string, env: DrainEnv, hop: number, push: Push): Promise<Response> {
  const sink = env.DRILL_SINK_ORIGIN;
  const match = /^\/v1\/drill\/(\d{1,20})\/(\d{1,4})$/.exec(path);
  if (!sink || !/^https:\/\/wmt-push-sink-staging\.[a-z0-9-]+\.workers\.dev$/.test(sink) || !match) {
    return json({ error: 'invalid staging drill' }, 400);
  }
  const offset = Number(match[2]);
  const body = await request.json() as { tag: string; sink: string; total: number; auth: string; p256dh: string };
  const { tag, total, auth, p256dh } = body;
  if (tag !== match[1] || body.sink !== sink || ![80, 1000].includes(total) || offset >= total ||
      offset % (EXTRA_RUNS * PUSHES_PER_RUN) !== (hop - 1) * PUSHES_PER_RUN ||
      typeof auth !== 'string' || !/^[\w-]{22}$/.test(auth) ||
      typeof p256dh !== 'string' || !/^[\w-]{87}$/.test(p256dh)) {
    return json({ error: 'invalid synthetic batch' }, 400);
  }
  const rows = Array.from({ length: Math.min(PUSHES_PER_RUN, total - offset) }, (_, i) => ({
    id: tag + '-' + (offset + i), user_id: 'qa-proof-' + (offset + i),
    title: 'QA reminder', body: 'Synthetic staging drill', url: '/today', urgent: true,
    devices: [{ endpoint: sink + '/drill/' + tag + '/' + (offset + i), auth, p256dh }],
  }));
  // Global fetch between same-zone Workers can fail with Cloudflare 1042.
  // No public-network fallback, even if a staging deployment lacks the binding.
  const binding = env.DRILL_SINK;
  if (!binding) return json({ error: 'missing binding' }, 503);
  let first = 0;
  const result = await run(env, async (device, payload, keys, urgent) => {
    const status = await push(device, payload, keys, urgent, binding);
    if (!first) first = Date.now();
    return status;
  }, CPU_BUDGET, rows);
  if (result.sent !== rows.length) return json({ error: 'synthetic delivery failed' }, 502);
  const next = offset + result.sent;
  if (hop === EXTRA_RUNS || next === total) return json({ tag, offset, sent: result.sent, first, last: Date.now() }, 200);
  if (!env.NOTIFY_SELF) return json({ error: 'missing binding' }, 503);
  const response = await env.NOTIFY_SELF.fetch(new Request('https://wmt-notify/v1/drill/' + tag + '/' + next, {
    method: 'POST',
    headers: { 'x-notify-drain': await drainToken(env.SUPABASE_SERVICE_KEY), 'x-notify-hop': String(hop + 1) },
    body: JSON.stringify({ tag, total, auth, p256dh, sink }),
  }));
  if (!response.ok) return json({ error: 'synthetic hop failed' }, 502);
  const rest = await response.json() as { tag: string; offset: number; sent: number; last: number };
  if (rest.tag !== tag || rest.offset !== next || rest.sent !== Math.min(total - next, (EXTRA_RUNS - hop) * PUSHES_PER_RUN)) {
    return json({ error: 'wrong synthetic receipt' }, 502);
  }
  return json({ tag, offset, sent: result.sent + rest.sent, first, last: rest.last }, 200);
}

export const QUEUE_DRILL_PATH = '/v1/drill-queue/';
/**
 * SALAH-QUEUE, staging only: POST /v1/drill-queue/<tag> puts the drill's 150 synthetic devices on the queue, 50 messages
 * of three, and answers when they were queued. The queued runs push to the fake sink and log numbers only; the runner's
 * tail checks every offset came once, none at 9 ms, all within 3 minutes (scripts/staging/drill). Same token as a drain.
 */
export async function handleQueueDrill(request: Request, env: DrainEnv): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (env.SENTRY_ENVIRONMENT !== 'staging') return json({ error: 'staging only' }, 403);
  const token = request.headers.get('x-notify-drain') ?? '';
  if (!env.SUPABASE_SERVICE_KEY || !sameText(token, await drainToken(env.SUPABASE_SERVICE_KEY))) return json({ error: 'forbidden' }, 403);
  const sink = env.DRILL_SINK_ORIGIN;
  const tag = new URL(request.url).pathname.slice(QUEUE_DRILL_PATH.length);
  const body = await request.json().catch(() => null) as { tag?: string; sink?: string; total?: number; auth?: string; p256dh?: string } | null;
  if (!sink || !/^https:\/\/wmt-push-sink-staging\.[a-z0-9-]+\.workers\.dev$/.test(sink) || !/^\d{1,20}$/.test(tag) || !body
      || body.tag !== tag || body.sink !== sink || body.total !== DRILL_TOTAL
      || typeof body.auth !== 'string' || !/^[\w-]{22}$/.test(body.auth) || typeof body.p256dh !== 'string' || !/^[\w-]{87}$/.test(body.p256dh)) {
    return json({ error: 'invalid synthetic batch' }, 400);
  }
  if (!env.SALAH_RUNS) return json({ error: 'no queue' }, 503);
  const messages = drillMessages({ tag, total: DRILL_TOTAL, auth: body.auth, p256dh: body.p256dh, sink });
  const at = Date.now();
  await env.SALAH_RUNS.sendBatch(messages);
  return json({ tag, queued: messages.length, at }, 200);
}
