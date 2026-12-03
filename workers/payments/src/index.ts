import { handle, type Env } from './handler';

// The one Workers runtime type this file uses (no @cloudflare/workers-types in this repo).
type ExecutionContext = { waitUntil(promise: Promise<unknown>): void };

/** wmt-payments: Paystack webhooks now; starting payments with PAY-02. */
export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return handle(request, env, { later: (work) => ctx.waitUntil(work) });
  },
};
