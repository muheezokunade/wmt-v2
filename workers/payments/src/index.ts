import { handle, retryDue, type Env } from './handler';

// The one Workers runtime type this file uses (no @cloudflare/workers-types in this repo).
type ExecutionContext = { waitUntil(promise: Promise<unknown>): void };

/** wmt-payments: Paystack webhooks and their retry sweep now; starting payments with PAY-02. */
export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return handle(request, env, { later: (work) => ctx.waitUntil(work) });
  },
  // Every 5 minutes (wrangler.toml): retry events whose verify failed for a passing reason.
  scheduled(_event: unknown, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(retryDue(env));
  },
};
