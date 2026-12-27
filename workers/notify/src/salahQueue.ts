import { rpc, run, type Env, type Push, type RunResult } from './sender';
import type { Device } from './webpush';

/**
 * SALAH-QUEUE (Reviewer, #830 27 Dec 01:12): more runs in a prayer's minute, still on the free plan. When salah alerts are
 * due, the cron's minute puts one message on a Cloudflare queue for every three devices, up to 60 (the database counts
 * them and keeps the day under 2,000 messages, about 6,000 operations). Each queued invocation takes one message and does
 * one ordinary run: claim three, push, report. A message is only "run once": no name, device or text, so the queue holds
 * no private data. No retry (the claim's lease covers a run that dies), and at most 10 at once (wrangler.toml), so the
 * database sees at most 10 claims together. No queue, or an error from it: the minute runs exactly as before.
 */
export type QueueBinding = { sendBatch(messages: Array<{ body: unknown }>): Promise<unknown> };
export type SalahQueueEnv = { SALAH_RUNS?: QueueBinding };
export const MOST_MESSAGES = 60;
export const DAY_CAP = 2000;
/** One run's calls: the claim, three pushes, the report (as extraRuns' CPU_BUDGET). */
export const QUEUED_RUN_BUDGET = 5;
type Log = Pick<Console, 'log' | 'error'>;

/** How many queued runs to start now, and starts them. Never throws: 0 means the minute runs as before. */
export async function fanOut(env: Env & SalahQueueEnv, log: Log = console): Promise<number> {
  if (!env.SALAH_RUNS || env.SEND_ENABLED !== 'true') return 0;
  try {
    const n = Number(await rpc(env, 'salah_fanout', { p_most: MOST_MESSAGES, p_day_cap: DAY_CAP })) || 0;
    const count = Math.max(0, Math.min(MOST_MESSAGES, Math.floor(n)));
    for (let i = 0; i < count; i += 100) {
      await env.SALAH_RUNS.sendBatch(Array.from({ length: Math.min(100, count - i) }, () => ({ body: { run: 1 } })));
    }
    if (count) log.log(`notify salah queue: ${count} runs queued`);
    return count;
  } catch (err) {
    log.error(`notify salah queue: ${err instanceof Error ? err.message : 'failed'}`);
    return 0;
  }
}

/** The staging drill's message: synthetic numbers and the fake sink only (see handleQueueDrill). */
export type DrillMessage = { tag: string; offset: number; total: number; auth: string; p256dh: string; sink: string };
type Message = { body: unknown; ack(): void };
export type Batch = { messages: readonly Message[] };
export type ConsumerEnv = Env & SalahQueueEnv & { SENTRY_ENVIRONMENT?: string; DRILL_SINK_ORIGIN?: string; DRILL_SINK?: { fetch(request: Request): Promise<Response> } };

const SINK = /^https:\/\/wmt-push-sink-staging\.[a-z0-9-]+\.workers\.dev$/;
export const DRILL_TOTAL = 150;
export const PUSHES_PER_MESSAGE = 3;

/** Valid only on staging, for the exact fake sink, with synthetic keys and an offset on the grid. */
export function drillMessage(body: unknown, env: ConsumerEnv): DrillMessage | null {
  const d = (body as { drill?: DrillMessage } | null)?.drill;
  if (!d || env.SENTRY_ENVIRONMENT !== 'staging' || !env.DRILL_SINK_ORIGIN || !SINK.test(env.DRILL_SINK_ORIGIN) || d.sink !== env.DRILL_SINK_ORIGIN) return null;
  if (!/^\d{1,20}$/.test(String(d.tag)) || d.total !== DRILL_TOTAL || !Number.isInteger(d.offset) || d.offset < 0 || d.offset >= d.total
      || d.offset % PUSHES_PER_MESSAGE !== 0 || !/^[\w-]{22}$/.test(String(d.auth)) || !/^[\w-]{87}$/.test(String(d.p256dh))) return null;
  return d;
}

/**
 * Each queued invocation: one run. A drill message (staging) runs its three synthetic rows to the fake sink and logs only
 * numbers. Every message is acknowledged, whatever happens: a failed run is never sent twice.
 */
export async function consume(batch: Batch, env: ConsumerEnv, push: Push, log: Log = console): Promise<void> {
  for (const message of batch.messages) {
    try {
      const drill = drillMessage(message.body, env);
      if (drill) {
        await runDrill(drill, env, push, log);
      } else if ((message.body as { run?: unknown } | null)?.run === 1) {
        const result: RunResult = await run(env, push, QUEUED_RUN_BUDGET);
        log.log(`notify queued run: ${result.mode}, ${result.claimed} claimed, ${result.sent} sent, ${result.failed} failed`);
      }
    } catch (err) {
      log.error(`notify queued run: ${err instanceof Error ? err.message : 'failed'}`);
    } finally {
      message.ack();
    }
  }
}

async function runDrill(d: DrillMessage, env: ConsumerEnv, push: Push, log: Log): Promise<void> {
  const binding = env.DRILL_SINK;
  if (!binding) throw new Error('missing binding');
  const rows = Array.from({ length: Math.min(PUSHES_PER_MESSAGE, d.total - d.offset) }, (_, i) => ({
    id: `${d.tag}-${d.offset + i}`, user_id: `qa-proof-${d.offset + i}`,
    title: 'QA salah alert', body: 'Synthetic staging drill', url: '/today', urgent: false, kind: 'salah',
    devices: [{ endpoint: `${d.sink}/drill/${d.tag}/${d.offset + i}`, auth: d.auth, p256dh: d.p256dh } as Device],
  }));
  let first = 0;
  const result = await run(env, async (device, payload, keys, urgent, _sink, ttl) => {
    const status = await push(device, payload, keys, urgent, binding, ttl);
    if (!first) first = Date.now();
    return status;
  }, QUEUED_RUN_BUDGET, rows);
  // Numbers only: the tail keeps this line for the proof (scripts/staging/drill/tail.jq).
  log.log(JSON.stringify({ drill: d.tag, offset: d.offset, sent: result.sent, first, last: Date.now() }));
}

/** The drill's messages: one for every three synthetic devices. */
export function drillMessages(d: Omit<DrillMessage, 'offset'>): Array<{ body: { drill: DrillMessage } }> {
  return Array.from({ length: Math.ceil(d.total / PUSHES_PER_MESSAGE) }, (_, i) => ({ body: { drill: { ...d, offset: i * PUSHES_PER_MESSAGE } } }));
}
