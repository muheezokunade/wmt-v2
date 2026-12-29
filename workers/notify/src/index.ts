import type { Env } from './sender';
import { EMAIL_REQUESTS, runEmail, transportFor, type EmailEnv } from './email';
import { NOTICE_REQUESTS, runOnboardingNotices, type NoticeEnv } from './onboardingNotice';
import { sendPush } from './webpush';
import { handleTestPush, type TestEnv } from './testPush';
import { DRAIN_PATH, everyMinute, handleDrain, type DrainEnv } from './extraRuns';
import { recordRun } from '../../shared/jobRun';

// The two Workers runtime types this file uses (no @cloudflare/workers-types in this repo).
type ScheduledEvent = { cron: string; scheduledTime: number };
type ExecutionContext = { waitUntil(promise: Promise<unknown>): void };

/** wmt-notify: sends due notifications every minute in production (wrangler.toml cron; none on staging, A-03). */
export default {
  async scheduled(_event: ScheduledEvent, env: Env & EmailEnv & NoticeEnv & DrainEnv, ctx: ExecutionContext): Promise<void> {
    const emailOn = env.EMAIL_SEND === 'true' && transportFor(env) !== null;
    // ONBOARDING-NOTICE: its own switch, never EMAIL_SEND's. The log has counts only, never a field of an email.
    const noticeOn = env.ONBOARDING_NOTICE_SEND === 'true';
    const started = Date.now();
    const work = everyMinute(env, sendPush, (emailOn ? EMAIL_REQUESTS : 0) + (noticeOn ? NOTICE_REQUESTS : 0), async () => {
      await runEmail(env, transportFor(env))
        .then((e) => console.log(`notify email: ${e.mode}, ${e.claimed} claimed, ${e.sent} sent, ${e.failed} failed`))
        .catch((err) => console.error(`notify email: ${err instanceof Error ? err.message : 'failed'}`));
      if (noticeOn) {
        await runOnboardingNotices(env)
          .then((n) => console.log(`notify onboarding: ${n.mode}, ${n.claimed} claimed, ${n.sent} sent, ${n.pretend} pretend, ${n.failed} failed`))
          .catch((err) => console.error(`notify onboarding: ${err instanceof Error ? err.message : 'failed'}`));
      }
    });
    ctx.waitUntil(work);
    // Two runs in a row that fail, or none for 5 minutes, and the watchdog says so.
    ctx.waitUntil(work.then(() => true, () => false).then((ok) => recordRun(env, 'notify_sender', started, ok)));
  },
  // D-08: POST /v1/test sends the member a test lock reminder now (Settings → Notifications).
  // F-02 step 2: POST /v1/drain is an extra run, called only through this Worker's own binding.
  async fetch(request: Request, env: TestEnv & DrainEnv): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === '/v1/test') return handleTestPush(request, env, sendPush);
    if (path === DRAIN_PATH || path.startsWith('/v1/drill/')) return handleDrain(request, env, sendPush);
    return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } });
  },
};
