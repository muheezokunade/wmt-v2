import { handle, retryDue, type Env } from './handler';
import { chargeRenewals } from './renewals';

// The one Workers runtime type this file uses (no @cloudflare/workers-types in this repo).
type ExecutionContext = { waitUntil(promise: Promise<unknown>): void };

/** wmt-payments: Paystack webhooks and their retry sweep, starting payments (PAY-02) and renewals (PAY-04). */
export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return handle(request, env, { later: (work) => ctx.waitUntil(work) });
  },
  // Every 5 minutes (wrangler.toml): retry events whose verify failed for a passing reason, and
  // charge the renewals that are due (PAY-04).
  scheduled(_event: unknown, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(Promise.allSettled([retryDue(env), chargeRenewals(env)]));
  },
};
