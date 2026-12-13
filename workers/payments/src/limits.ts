/**
 * AP-08 (#296): the claim size of each payments job, as bounded configuration.
 *
 * Workers Free allows 50 subrequests per run, and every Supabase call and Paystack call is one. Each
 * job spends a fixed 2 (payment_queue_age and its claim) plus up to `perItem` for every item it claims:
 *   retries   verify, apply (or record), mark                    3 per event
 *   renewals  charge_authorization, then renewal_failed if it's refused   2 per renewal
 *   sweep     verify, apply_payment_success                      2 per payment
 * So `max` is the most a run can claim and stay inside the budget. A configured value outside
 * [min, max] is clamped, and one that isn't a whole number is ignored; both are logged. Raising
 * capacity is a config change (wrangler vars) as long as it stays at or under max, and max only
 * moves if the budget does (a paid Workers plan) or a job spends fewer subrequests per item.
 */
export const SUBREQUEST_BUDGET = 50;
const FIXED = 2;

export type PaymentsJobName = 'retries' | 'renewals' | 'sweep';
export type BatchVar = 'RETRIES_BATCH_SIZE' | 'RENEWALS_BATCH_SIZE' | 'SWEEP_BATCH_SIZE';

type JobLimit = { variable: BatchVar; perItem: number; min: number; default: number };

const JOBS: Record<PaymentsJobName, JobLimit> = {
  // Was 20, which could reach 61 subrequests; 15 leaves one item of headroom under the max of 16.
  retries: { variable: 'RETRIES_BATCH_SIZE', perItem: 3, min: 1, default: 15 },
  renewals: { variable: 'RENEWALS_BATCH_SIZE', perItem: 2, min: 1, default: 20 },
  sweep: { variable: 'SWEEP_BATCH_SIZE', perItem: 2, min: 1, default: 20 },
};

export type Bounds = { variable: BatchVar; perItem: number; fixed: number; min: number; default: number; max: number };

export function bounds(job: PaymentsJobName): Bounds {
  const j = JOBS[job];
  return { ...j, fixed: FIXED, max: Math.floor((SUBREQUEST_BUDGET - FIXED) / j.perItem) };
}

export const JOB_NAMES = Object.keys(JOBS) as PaymentsJobName[];

/** The claim size for a run: the configured value, bounded; the default when unset or not a whole number. */
export function batchSize(job: PaymentsJobName, env: Partial<Record<BatchVar, string>>, warn: (line: string) => void = console.warn): number {
  const b = bounds(job);
  const raw = env[b.variable];
  if (raw === undefined || raw.trim() === '') return b.default;
  if (!/^\s*\d+\s*$/.test(raw)) {
    warn(JSON.stringify({ event: 'batch_size_ignored', variable: b.variable, reason: 'not a whole number', used: b.default }));
    return b.default;
  }
  const n = Number(raw);
  const used = Math.min(Math.max(n, b.min), b.max);
  if (used !== n) warn(JSON.stringify({ event: 'batch_size_clamped', variable: b.variable, configured: n, used, min: b.min, max: b.max }));
  return used;
}

/** One line per run, so capacity can be judged from the logs: claim size, claimed, queue age and duration. */
export function logJob(line: { job: PaymentsJobName; limit: number; claimed: number; queue_age_s: number | null; ms: number }, log: (line: string) => void = console.log): void {
  log(JSON.stringify({ event: 'payments_job', ...line }));
}
