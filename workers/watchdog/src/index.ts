import { recordRun, type JobRunEnv } from '../../shared/jobRun';

/**
 * AUD-05: the watchdog. It asks read_job_health() for every job that is late, missing or failing, and throws when
 * there is one, so Sentry (entry.ts) emails Muheez. It also throws when the database doesn't answer: a check that
 * can't be made is a problem too. Only job names and states ever leave the database: no member, no error text.
 */
export type WatchdogEnv = JobRunEnv & {
  /** Jobs that don't run in this environment, such as "notify_sender,payments_*" on staging. */
  IGNORE_JOBS?: string;
};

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

async function ask(env: WatchdogEnv): Promise<Array<{ job: string; state: string }>> {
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
  return rows.map((row) => {
    if (typeof row?.job !== 'string' || !/^[a-z0-9_-]{1,100}$/.test(row.job)
      || !['late', 'missing', 'failing'].includes(row.state)) throw new Error('invalid job health');
    return { job: row.job as string, state: row.state as string };
  }).filter(({ job }) => job === 'watchdog' || !skip(job));
}

/** What is wrong now, in a fixed order; empty when everything is on time. One retry, so a blip isn't an email. */
export async function problems(env: WatchdogEnv, retryAfter = RETRY_MS): Promise<string[]> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return (await ask(env)).map((row) => `${row.job} is ${row.state}`).sort();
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
  const found = await problems(env, retryAfter);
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
      issues = await ask(env);
    } catch {
      issues = [{ job: 'watchdog', state: 'unknown' }];
    }
    return Response.json(issues.length ? issues : [{ job: 'watchdog', state: 'ok' }], {
      status: issues.length ? 500 : 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  },
};
