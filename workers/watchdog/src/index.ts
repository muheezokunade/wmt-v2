import { recordRun, type JobRunEnv } from '../../shared/jobRun';

/**
 * AUD-05: the watchdog. It asks read_job_health() for every job that is late, missing or failing, and throws when
 * there is one, so Sentry (entry.ts) emails Muheez. It also throws when the database doesn't answer: a check that
 * can't be made is a problem too. Only job names and states ever leave the database: no member, no error text.
 */
export type WatchdogEnv = JobRunEnv & {
  /** Jobs that don't run in this environment, such as "notify_sender,payments_*" on staging. */
  IGNORE_JOBS?: string;
  /** When this watchdog was deployed (ISO), passed with --var. Without it, "missing" is reported as the database says. */
  DEPLOYED_AT?: string;
};

/**
 * SENTRY-1 (#27, 19 Dec): a job with no receipt yet is "missing" only once its first slot since the watchdog was
 * deployed has passed, plus its grace. The database already waits for the first slot after the job's expectation
 * was added (F-07), but a Worker can go live long after that: payments went live at 03:30 Lagos and its daily
 * reconcile (00:32 UTC) was reported missing for 20 hours. The go-live steps deploy the watchdog again after a
 * Worker, so its deploy time is never before the Worker's. A job that has run and then stopped is "late", not
 * "missing", and is never held back here; nor is "failing".
 */
const MINUTE = 60_000;
/** Daily or weekly jobs: their UTC time (and ISO weekdays), with the database's hour of grace (job_expectations). */
const CALENDAR: Record<string, { hour: number; minute: number; days?: number[] }> = {
  payments_reconcile: { hour: 0, minute: 32 },
  'wmt-end-cancelled-memberships': { hour: 0, minute: 20 },
  'wmt-family-prompts': { hour: 7, minute: 0, days: [1, 4] },
};
const CALENDAR_GRACE = 60 * MINUTE;
/** Hourly database jobs: an hour and their 5 minutes of grace. */
const HOURLY = new Set(['wmt-trial-payments', 'wmt-block-lapsed-memberships', 'wmt-renewal-reminders', 'wmt-expire-pardons', 'queue-learn-milestones']);
/** Everything else runs every few minutes: the longest gap the database allows any of them (16 minutes). */
const SHORT_GRACE = 16 * MINUTE;

/** When a job that has never run starts to count as missing, for a watchdog deployed at `deployedAt`. */
export function missingFrom(job: string, deployedAt: number): number {
  const slot = CALENDAR[job];
  if (slot) {
    const day = new Date(deployedAt);
    for (let i = 0; i <= 8; i += 1) {
      const due = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + i, slot.hour, slot.minute);
      const isoDay = ((new Date(due).getUTCDay() + 6) % 7) + 1;
      if (due > deployedAt && (!slot.days || slot.days.includes(isoDay))) return due + CALENDAR_GRACE;
    }
  }
  if (HOURLY.has(job)) return deployedAt + 65 * MINUTE;
  return deployedAt + SHORT_GRACE;
}

/** The deploy time, if it's a real time no later than now; otherwise nothing is held back. */
function deployedAt(env: WatchdogEnv, at: number): number | null {
  const when = env.DEPLOYED_AT ? Date.parse(env.DEPLOYED_AT) : NaN;
  return Number.isFinite(when) && when <= at ? when : null;
}

/** "notify_sender,payments_*" -> a test for job names (the same rule as scripts/ops/job-health.mjs). */
export function ignored(list = ''): (job: string) => boolean {
  const parts = list.split(',').map((part) => part.trim()).filter(Boolean);
  return (job) => parts.some((part) => (part.endsWith('*') ? job.startsWith(part.slice(0, -1)) : job === part));
}

/**
 * Sentry emails once for each new issue, and stays quiet while an issue is open. So the fingerprint is the day and
 * exactly what is wrong: one email when a problem starts, one more each day it lasts, and a new one if it changes.
 */
export class WatchdogError extends Error {
  readonly fingerprint: string[];
  constructor(problems: string[], at: number) {
    super(`WMT watchdog: ${problems.join('; ')}`);
    this.name = 'WatchdogError';
    this.fingerprint = ['watchdog', new Date(at).toISOString().slice(0, 10), ...problems];
  }
}

const RETRY_MS = 5_000;
const wait = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function ask(env: WatchdogEnv, at: number): Promise<Array<{ job: string; state: string }>> {
  const key = env.SUPABASE_SERVICE_KEY;
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/read_job_health`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json', ...(key.startsWith('sb_') ? {} : { Authorization: `Bearer ${key}` }) },
    body: '{}',
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const rows: unknown = await response.json();
  if (!Array.isArray(rows)) throw new Error('not a list');
  const skip = ignored(env.IGNORE_JOBS);
  const since = deployedAt(env, at);
  return rows.map((row) => {
    if (typeof row?.job !== 'string' || !/^[a-z0-9_-]{1,100}$/.test(row.job)
      || !['late', 'missing', 'failing'].includes(row.state)) throw new Error('invalid job health');
    return { job: row.job as string, state: row.state as string };
  }).filter(({ job }) => job === 'watchdog' || !skip(job))
    // SENTRY-1: not yet had its first slot since this watchdog was deployed.
    .filter(({ job, state }) => !(since !== null && state === 'missing' && at < missingFrom(job, since)));
}

/**
 * EMAIL-LIMIT: sign-in codes come out of 300 emails a day (Brevo Free). From this many people sent one in 24 hours, it's
 * a problem to hear about: about 1.2 emails each, so near 250. Fixed words, so it's one email a day, not one each time.
 */
export const DAILY_EMAILS = 300;
export const CODES_WARN = 210;
export const CODES_PROBLEM = `sign-in emails are nearly used up (${CODES_WARN} or more people sent a code in 24 hours, of about ${DAILY_EMAILS} emails a day); ask newcomers to tap Continue with Google, which needs no email`;

/** Quiet when it can't be read (an older database without the count): the job check already says if the database is down. */
async function codesProblem(env: WatchdogEnv): Promise<string[]> {
  try {
    const key = env.SUPABASE_SERVICE_KEY;
    const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/sign_in_codes_sent`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json', ...(key.startsWith('sb_') ? {} : { Authorization: `Bearer ${key}` }) },
      body: '{}',
      signal: AbortSignal.timeout(20_000),
    });
    const sent: unknown = response.ok ? await response.json() : null;
    return typeof sent === 'number' && sent >= CODES_WARN ? [CODES_PROBLEM] : [];
  } catch {
    return [];
  }
}

/** What is wrong now, in a fixed order; empty when everything is on time. One retry, so a blip isn't an email. */
export async function problems(env: WatchdogEnv, retryAfter = RETRY_MS, at = Date.now()): Promise<string[]> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return (await ask(env, at)).map((row) => `${row.job} is ${row.state}`).sort();
    } catch {
      // The reason stays out of the message: it would split one outage into many emails.
      if (attempt === 2) return ['the database did not answer'];
      await wait(retryAfter);
    }
  }
}

export async function check(env: WatchdogEnv, at: number, retryAfter = RETRY_MS): Promise<void> {
  // Its own receipt first: the GitHub check (job-health.yml) then notices when the watchdog itself has stopped.
  await recordRun(env, 'watchdog', at, true);
  const found = [...await problems(env, retryAfter, at), ...await codesProblem(env)];
  if (found.length) throw new WatchdogError(found, at);
  console.log(JSON.stringify({ event: 'watchdog', ok: true }));
}

export default {
  // Awaited, not waitUntil: Cloudflare marks the run failed and Sentry sees the error.
  async scheduled(event: { scheduledTime?: number }, env: WatchdogEnv): Promise<void> {
    await check(env, event.scheduledTime ?? Date.now());
  },
  async fetch(request: Request, env: WatchdogEnv): Promise<Response> {
    if (new URL(request.url).pathname !== '/') return new Response(null, { status: 404 });
    if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });

    // Never call check() here. A monitor writing receipts would hide a stopped cron.
    let issues;
    try {
      issues = await ask(env, Date.now());
    } catch {
      issues = [{ job: 'watchdog', state: 'unknown' }];
    }
    return Response.json(issues.length ? issues : [{ job: 'watchdog', state: 'ok' }], {
      status: issues.length ? 500 : 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  },
};
