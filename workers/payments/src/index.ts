import { handle, retryDue, sweepPending, type Env } from './handler';
import { reconcile } from './reconcile';
import { storeRoom, sweepStore } from './store';
import { chargeRenewals } from './renewals';
import { recordRun, type WorkerJob } from '../../shared/jobRun';

/**
 * A-03 (#333): the one production cron (wrangler.toml). Workers Free allows 5 crons per account and 50
 * subrequests per run, so the Worker has a single every-minute cron and does one job per run:
 *   00:32 UTC            reconcile with Paystack (PAY-05), in a sweep slot so no retry run is lost
 *   minutes 0, 5, 10…    retry webhook events whose verify failed for a passing reason (PAY-03)
 *   minutes 1, 6, 11…    charge the renewals that are due (PAY-04)
 *   every other minute   apply payments Paystack has that we missed (PAY-08), then the store's (G-05b)
 * Staging has no cron: .github/workflows/staging-jobs.yml runs a job there on demand.
 */
export const PAYMENTS_CRON = '* * * * *';
export type PaymentsJob = 'reconcile' | 'retries' | 'renewals' | 'sweep';

export function jobAt(scheduledTime: number): PaymentsJob {
  const at = new Date(scheduledTime);
  if (at.getUTCHours() === 0 && at.getUTCMinutes() === 32) return 'reconcile';
  const slot = at.getUTCMinutes() % 5;
  return slot === 0 ? 'retries' : slot === 1 ? 'renewals' : 'sweep';
}

/** Runs one job; resolves false (and logs cron_failed) when it fails, never rejects. */
export function runJob(job: PaymentsJob, env: Env): Promise<boolean> {
  const work: Promise<unknown> = job === 'reconcile' ? reconcile(env) : job === 'retries' ? retryDue(env) : job === 'renewals' ? chargeRenewals(env) : sweepPending(env).then(() => sweepStore(env, storeRoom(env)));
  return work.then(() => true, (error: unknown) => {
    // Audit (6 Dec): a failing run was dropped silently; log it.
    console.error(JSON.stringify({ event: 'cron_failed', job, message: error instanceof Error ? error.message.slice(0, 200) : 'error' }));
    return false;
  });
}

/** AUD-05: what each job is called in private.job_expectations. */
export const RECEIPTS: Record<PaymentsJob, WorkerJob> = {
  reconcile: 'payments_reconcile', retries: 'payments_webhook_retries', renewals: 'payments_renewals', sweep: 'payments_pending_sweep',
};

/** The cron's run: the job, then its receipt, so the watchdog knows when one stops or keeps failing. */
async function runAndRecord(job: PaymentsJob, env: Env): Promise<void> {
  const started = Date.now();
  await recordRun(env, RECEIPTS[job], started, await runJob(job, env));
}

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
  // A-03: one job per run, chosen by the minute (see jobAt above).
  scheduled(event: { cron?: string; scheduledTime?: number }, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(runAndRecord(jobAt(event.scheduledTime ?? Date.now()), env));
  },
};
