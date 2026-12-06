import { handle, retryDue, sweepPending, type Env } from './handler';
import { RECONCILE_CRON, reconcile } from './reconcile';
import { chargeRenewals } from './renewals';

export const SWEEP_CRON = '* * * * *';

// The one Workers runtime type this file uses (no @cloudflare/workers-types in this repo).
type ExecutionContext = { waitUntil(promise: Promise<unknown>): void };

/** wmt-payments: Paystack webhooks and their retry sweep, starting payments (PAY-02), renewals (PAY-04) and nightly reconciliation (PAY-05). */
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      return await handle(request, env, { later: (work) => ctx.waitUntil(work) });
    } catch (error) {
      // Never a bare 500: the app gets JSON it can read (with CORS), and the log says what failed.
      console.error(JSON.stringify({ event: 'worker_error', path: new URL(request.url).pathname, message: error instanceof Error ? error.message.slice(0, 200) : 'error' }));
      const origin = request.headers.get('Origin');
      return new Response(JSON.stringify({ error: 'server_error' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}) },
      });
    }
  },
  // Every 5 minutes (wrangler.toml): retry events whose verify failed for a passing reason, and
  // charge the renewals that are due (PAY-04). Nightly at 00:30 UTC: reconcile with Paystack (PAY-05).
  scheduled(event: { cron?: string }, env: Env, ctx: ExecutionContext): void {
    // PAY-08 (audit, 6 Dec): every minute, apply payments Paystack has that we missed.
    if (event.cron === SWEEP_CRON) {
      ctx.waitUntil(sweepPending(env).catch((error: unknown) => {
        console.error(JSON.stringify({ event: 'cron_failed', job: 'pending_sweep', message: error instanceof Error ? error.message.slice(0, 200) : 'error' }));
      }));
      return;
    }
    ctx.waitUntil(event.cron === RECONCILE_CRON ? reconcile(env) : Promise.allSettled([retryDue(env), chargeRenewals(env)]).then((results) => {
      // Audit (6 Dec): a failing sweep or renewal run was dropped silently; log it.
      results.forEach((result, i) => {
        if (result.status === 'rejected') {
          console.error(JSON.stringify({ event: 'cron_failed', job: i === 0 ? 'webhook_retries' : 'renewals',
            message: result.reason instanceof Error ? result.reason.message.slice(0, 200) : 'error' }));
        }
      });
    }));
  },
};
