import { REQUEST_BUDGET, run, type Env, type Push, type RunResult } from './sender';

/**
 * Workers Free limits both CPU and outside requests. Each invocation sends to at
 * most four devices. One scheduled run and three extra runs can therefore reach
 * 16 single-device members per tick. Even if all calls share a 50-request limit,
 * 4 × (claim + 4 pushes + report) + 3 bindings + 21 email + 1 receipt = 49.
 * Claims use row locks and leases. A failed binding leaves the next batch queued.
 */
export const PUSHES_PER_RUN = 4;
const CLAIM_AND_REPORT = 2;
const CPU_BUDGET = PUSHES_PER_RUN + CLAIM_AND_REPORT;
export const EXTRA_RUNS = 3;
export const DRAIN_PATH = '/v1/drain';

export type SelfBinding = { fetch(request: Request): Promise<Response> };
export type DrainEnv = Env & { NOTIFY_SELF?: SelfBinding; SENTRY_ENVIRONMENT?: string; DRILL_SINK_ORIGIN?: string };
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
  try {
    result = await run(env, push, Math.min(CPU_BUDGET, REQUEST_BUDGET - 1 - emailRequests - nextRunReserve(env, 0)));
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
    // The SQL preflight and actual claim are separate transactions. On staging,
    // reject a changed batch before contacting any device or reporting delivery.
    const drillSink = env.SENTRY_ENVIRONMENT === 'staging' ? env.DRILL_SINK_ORIGIN : undefined;
    if (env.SENTRY_ENVIRONMENT === 'staging' && !drillSink) throw new Error('Missing staging sink');
    result = await run(env, push, Math.min(CPU_BUDGET, REQUEST_BUDGET - nextRunReserve(env, hop)), drillSink);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'failed';
    log.error(`notify extra run ${hop}: ${message}`);
    return json({ error: message }, 500);
  }
  log.log(summary(`notify extra run ${hop}`, result));
  if (result.full) await startExtraRun(env, hop + 1, log);
  return json(result, 200);
}
