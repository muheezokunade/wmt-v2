import type { Env } from './sender';
import { EMAIL_REQUESTS, runEmail, transportFor, type EmailEnv } from './email';
import { sendPush } from './webpush';
import { handleTestPush, type TestEnv } from './testPush';
import { DRAIN_PATH, QUEUE_DRILL_PATH, everyMinute, handleDrain, handleQueueDrill, type DrainEnv } from './extraRuns';
import { consume, type Batch } from './salahQueue';
import { recordRun } from '../../shared/jobRun';
import { fetchWantedTimes } from './prayerTimes';

// The two Workers runtime types this file uses (no @cloudflare/workers-types in this repo).
type ScheduledEvent = { cron: string; scheduledTime: number };
type ExecutionContext = { waitUntil(promise: Promise<unknown>): void };

/** wmt-notify: sends due notifications every minute in production (wrangler.toml cron; none on staging, A-03). */
export default {
  async scheduled(_event: ScheduledEvent, env: Env & EmailEnv & DrainEnv, ctx: ExecutionContext): Promise<void> {
    const emailOn = env.EMAIL_SEND === 'true' && transportFor(env) !== null;
    const started = Date.now();
    const work = everyMinute(env, sendPush, emailOn ? EMAIL_REQUESTS : 0, () =>
      runEmail(env, transportFor(env))
        .then((e) => console.log(`notify email: ${e.mode}, ${e.claimed} claimed, ${e.sent} sent, ${e.failed} failed`))
        .catch((err) => console.error(`notify email: ${err instanceof Error ? err.message : 'failed'}`)));
    ctx.waitUntil(work);
    // Two runs in a row that fail, or none for 5 minutes, and the watchdog says so.
    ctx.waitUntil(work.then(() => true, () => false).then((ok) => recordRun(env, 'notify_sender', started, ok)));
    // SALAH-ALERTS: after the sending, as it can wait a minute: the prayer times the database asked for (places only).
    ctx.waitUntil(work.catch(() => undefined).then(() => fetchWantedTimes(env))
      .then((p) => { if (p.wanted > 0) console.log(`notify prayer times: ${p.saved} saved, ${p.failed} to try again`); })
      .catch((err) => console.error(`notify prayer times: ${err instanceof Error ? err.message : 'failed'}`)));
  },
  // SALAH-QUEUE: one queued run for each message (wrangler.toml: one message at a time, no retry, at most 10 at once).
  async queue(batch: Batch, env: DrainEnv): Promise<void> {
    await consume(batch, env, sendPush);
  },
  // D-08: POST /v1/test sends the member a test lock reminder now (Settings → Notifications).
  // F-02 step 2: POST /v1/drain is an extra run, called only through this Worker's own binding.
  async fetch(request: Request, env: TestEnv & DrainEnv): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === '/v1/test') return handleTestPush(request, env, sendPush);
    if (path === DRAIN_PATH || path.startsWith('/v1/drill/')) return handleDrain(request, env, sendPush);
    if (path.startsWith(QUEUE_DRILL_PATH)) return handleQueueDrill(request, env);
    return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } });
  },
};
