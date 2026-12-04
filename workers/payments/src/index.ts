import { handle, retryDue, type Env } from './handler';
import { RECONCILE_CRON, reconcile } from './reconcile';
import { chargeRenewals } from './renewals';

// The one Workers runtime type this file uses (no @cloudflare/workers-types in this repo).
type ExecutionContext = { waitUntil(promise: Promise<unknown>): void };

/** wmt-payments: Paystack webhooks and their retry sweep, starting payments (PAY-02), renewals (PAY-04) and nightly reconciliation (PAY-05). */
export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return handle(request, env, { later: (work) => ctx.waitUntil(work) });
  },
  // Every 5 minutes (wrangler.toml): retry events whose verify failed for a passing reason, and
  // charge the renewals that are due (PAY-04). Nightly at 00:30 UTC: reconcile with Paystack (PAY-05).
  scheduled(event: { cron?: string }, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(event.cron === RECONCILE_CRON ? reconcile(env) : Promise.allSettled([retryDue(env), chargeRenewals(env)]));
  },
};
