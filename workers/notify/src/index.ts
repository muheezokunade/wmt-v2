import { run, type Env } from './sender';
import { sendPush } from './webpush';

// The two Workers runtime types this file uses (no @cloudflare/workers-types in this repo).
type ScheduledEvent = { cron: string; scheduledTime: number };
type ExecutionContext = { waitUntil(promise: Promise<unknown>): void };

/** wmt-notify: sends due notifications every minute in production (wrangler.toml cron; none on staging, A-03). */
export default {
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      run(env, sendPush).then((r) => console.log(`notify: ${r.mode}, ${r.claimed} claimed, ${r.sent} sent, ${r.failed} failed, ${r.gone} devices gone`)),
    );
  },
  async fetch(): Promise<Response> {
    return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } });
  },
};
