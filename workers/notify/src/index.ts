import type { Env } from './sender';
import { EMAIL_REQUESTS, runEmail, transportFor, type EmailEnv } from './email';
import { sendPush } from './webpush';
import { handleTestPush, type TestEnv } from './testPush';
import { DRAIN_PATH, everyMinute, handleDrain, type DrainEnv } from './extraRuns';

// The two Workers runtime types this file uses (no @cloudflare/workers-types in this repo).
type ScheduledEvent = { cron: string; scheduledTime: number };
type ExecutionContext = { waitUntil(promise: Promise<unknown>): void };

/** wmt-notify: sends due notifications every minute in production (wrangler.toml cron; none on staging, A-03). */
export default {
  async scheduled(_event: ScheduledEvent, env: Env & EmailEnv & DrainEnv, ctx: ExecutionContext): Promise<void> {
    // F-02: push and email share one invocation's 50 outside requests, so when email is on, the
    // push run leaves room for a full email run. F-02 step 2: a full claim starts extra runs (extraRuns.ts).
    const emailOn = env.EMAIL_SEND === 'true' && transportFor(env) !== null;
    ctx.waitUntil(everyMinute(env, sendPush, emailOn ? EMAIL_REQUESTS : 0, () =>
      // D-08: then urgent reminders by email for members with no phone (off until a provider is chosen).
      runEmail(env, transportFor(env))
        .then((e) => console.log(`notify email: ${e.mode}, ${e.claimed} claimed, ${e.sent} sent, ${e.failed} failed`))
        .catch((err) => console.error(`notify email: ${err instanceof Error ? err.message : 'failed'}`))));
  },
  // D-08: POST /v1/test sends the member a test lock reminder now (Settings → Notifications).
  // F-02 step 2: POST /v1/drain is an extra run, called only through this Worker's own binding.
  async fetch(request: Request, env: TestEnv & DrainEnv): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === '/v1/test') return handleTestPush(request, env, sendPush);
    if (path === DRAIN_PATH) return handleDrain(request, env, sendPush);
    return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } });
  },
};
