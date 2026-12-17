/**
 * AUD-05: each scheduled Worker job leaves a receipt in the database (record_job_run), so read_job_health() can say
 * when one is late, missing or failing. One Supabase call per run, counted in each Worker's request budget.
 */
export type JobRunEnv = { SUPABASE_URL: string; SUPABASE_SERVICE_KEY: string };

/** The jobs the database expects from Workers (private.job_expectations). */
export type WorkerJob = 'notify_sender' | 'payments_pending_sweep' | 'payments_webhook_retries' | 'payments_renewals' | 'payments_reconcile' | 'watchdog';

const headers = (key: string): Record<string, string> => ({
  apikey: key, 'Content-Type': 'application/json', ...(key.startsWith('sb_') ? {} : { Authorization: `Bearer ${key}` }),
});

/** Never throws: a job that did its work hasn't failed because its receipt didn't arrive. It shows as late instead. */
export async function recordRun(env: JobRunEnv, job: WorkerJob, startedAt: number, ok: boolean): Promise<void> {
  try {
    const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/record_job_run`, {
      method: 'POST',
      headers: headers(env.SUPABASE_SERVICE_KEY),
      body: JSON.stringify({ p_job: job, p_started_at: new Date(startedAt).toISOString(), p_ok: ok, ...(ok ? {} : { p_error_code: 'FAILED' }) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) console.error(JSON.stringify({ event: 'job_receipt_failed', job, status: response.status }));
  } catch {
    console.error(JSON.stringify({ event: 'job_receipt_failed', job }));
  }
}
