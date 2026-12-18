import { REQUEST_BUDGET, run, type Env } from './sender';
import { EMAIL_REQUESTS, runEmail, transportFor, type EmailEnv } from './email';
import { sendPush } from './webpush';
import { handleTestPush, type TestEnv } from './testPush';
import { recordRun } from '../../shared/jobRun';

// The two Workers runtime types this file uses (no @cloudflare/workers-types in this repo).
type ScheduledEvent = { cron: string; scheduledTime: number };
type ExecutionContext = { waitUntil(promise: Promise<unknown>): void };

/** wmt-notify: sends due notifications every minute in production (wrangler.toml cron; none on staging, A-03). */
export default {
  async scheduled(_event: ScheduledEvent, env: Env & EmailEnv, ctx: ExecutionContext): Promise<void> {
    // F-02: push and email share one invocation's 50 outside requests, so when email is on, the
    // push run leaves room for a full email run. AUD-05: and always for the run's own receipt.
    const emailOn = env.EMAIL_SEND === 'true' && transportFor(env) !== null;
    const started = Date.now();
    const work =
      run(env, sendPush, Math.min(2 + 3, REQUEST_BUDGET - 1 - (emailOn ? EMAIL_REQUESTS : 0)))
        .then((r) => console.log(`notify: ${r.mode}, ${r.claimed} claimed, ${r.sent} sent, ${r.failed} failed, ${r.gone} devices gone`))
        // D-08: then urgent reminders by email for members with no phone (off until a provider is chosen).
        .finally(() => runEmail(env, transportFor(env))
          .then((e) => console.log(`notify email: ${e.mode}, ${e.claimed} claimed, ${e.sent} sent, ${e.failed} failed`))
          .catch((err) => console.error(`notify email: ${err instanceof Error ? err.message : 'failed'}`)));
    ctx.waitUntil(work);
    // Two runs in a row that fail, or none for 5 minutes, and the watchdog says so.
    ctx.waitUntil(work.then(() => true, () => false).then((ok) => recordRun(env, 'notify_sender', started, ok)));
  },
  // D-08: POST /v1/test sends the member a test lock reminder now (Settings → Notifications).
  async fetch(request: Request, env: TestEnv): Promise<Response> {
    if (new URL(request.url).pathname === '/v1/test') return handleTestPush(request, env, sendPush);
    return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } });
  },
};
