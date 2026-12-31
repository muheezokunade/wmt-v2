import { reportCheck } from './report-check.mjs';
import { readFileSync } from 'node:fs';

const { GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_EVENT_PATH } = process.env;
if (GITHUB_REPOSITORY !== 'muheezokunade/wmt-v2' || !GITHUB_TOKEN || !GITHUB_EVENT_PATH) throw new Error('AP-06 requires WMT Actions context');
const payload = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'));
const run = payload.workflow_run;
// A workflow with a run-name gives each run its own name (Backups: "Backups: backup production"), so go by the workflow's.
const workflow = payload.workflow?.name ?? run?.name;
// Never check out or execute a PR head; never open issues for PR results.
if (!run || run.head_branch !== 'main' || !['push','schedule','workflow_dispatch'].includes(run.event) ||
    run.head_repository?.full_name !== GITHUB_REPOSITORY || payload.repository?.full_name !== GITHUB_REPOSITORY) {
  console.log('AP-06: ignoring non-main check'); process.exit(0);
}
const root = 'https://api.github.com/repos/' + GITHUB_REPOSITORY;
async function request(path, method = 'GET', body) {
  const r = await fetch(root + path, {
    method, headers: { Authorization: 'Bearer ' + GITHUB_TOKEN, Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error('GitHub API ' + method + ' ' + path.split('?')[0] + ': HTTP ' + r.status);
  return r.status === 204 ? null : r.json();
}
async function pages(path, key) {
  const all = [];
  for (let p = 1; p <= 100; p++) {
    const result = await request(path + (path.includes('?') ? '&' : '?') + 'per_page=100&page=' + p);
    const rows = key ? result[key] : result;
    all.push(...rows);
    if (rows.length < 100) return all;
  }
  throw new Error('AP-06 pagination cap reached; refusing partial deduplication');
}
const api = {
  list: () => pages('/issues?state=all&labels=check-failure'),
  comments: n => pages('/issues/' + n + '/comments'),
  create: body => request('/issues', 'POST', body),
  comment: (n, body) => request('/issues/' + n + '/comments', 'POST', { body }),
  close: n => request('/issues/' + n, 'PATCH', { state: 'closed', state_reason: 'completed' }),
};
// Explicit ownership; unknown jobs in an approved workflow get the workflow's fallback.
const owners = {
  CI: 'scale', 'Deploy to Cloudflare Pages': 'scale', 'Database migrations': 'scale', 'Migration dry run': 'scale',
  'Account deletion': 'security', 'Auth email settings': 'security', 'File retention': 'security',
  Backups: 'jobs', 'Staging cleanup': 'jobs', 'Workers': 'jobs', 'Qur’an reader Worker': 'jobs', 'Registration Worker': 'security', 'Watchdog Worker': 'jobs',
  Uptime: 'jobs', 'Job health': 'jobs', 'Alert drill': 'jobs', 'Race tests': 'jobs', 'Slow queries': 'scale',
  'A-06 capacity': 'scale', 'Nightly checks': 'jobs', 'Dependency audit': 'security', 'Engineering readiness': 'scale', 'Secret scan': 'security',
};
if (!Object.hasOwn(owners, workflow)) throw new Error('AP-06 unregistered workflow');
const jobs = await pages('/actions/runs/' + run.id + '/attempts/' + run.run_attempt + '/jobs', 'jobs');
// Some workflow-level failures have no completed failing job to route. Keep this
// incident separate from per-job failures and let a successful rerun close it.
const failedConclusions = new Set(['startup_failure', 'failure', 'timed_out', 'action_required', 'stale']);
const hasReportedFailure = jobs.some(job => job.completed_at && failedConclusions.has(job.conclusion));
if (run.conclusion === 'success' || (!hasReportedFailure && failedConclusions.has(run.conclusion))) {
  const outcome = await reportCheck(api, {
    branch: run.head_branch, event: run.event, domain: owners[workflow],
    workflow, job: 'Workflow startup', runId: run.id,
    attempt: run.run_attempt, jobId: 0, completedAt: run.updated_at,
    url: run.html_url, conclusion: run.conclusion,
    firstFailure: 'No completed failing jobs reported',
  });
  console.log('AP-06: workflow startup: ' + outcome);
}
// GitHub records a job stopped for taking too long as "cancelled", like one somebody cancelled or a newer run replaced. Only
// its note on the job tells them apart, and only the first is a failure.
async function tookTooLong(job) {
  const notes = await request('/check-runs/' + job.id + '/annotations?per_page=100');
  return notes.some(note => /exceeded the maximum execution time/i.test(note.message ?? ''));
}
for (const job of jobs) {
  if (!job.completed_at || !job.conclusion) continue;
  // Workers has explicitly separate payment and file/notification paths.
  const domain = workflow === 'Workers' && /paystack|payments/i.test(job.name) ? 'payments' : owners[workflow];
  const hung = job.conclusion === 'cancelled' && await tookTooLong(job);
  const failed = job.steps?.find(s => s.conclusion === 'failure' || s.conclusion === 'timed_out' || (hung && s.conclusion === 'cancelled'));
  const outcome = await reportCheck(api, {
    branch: run.head_branch, event: run.event, domain, workflow, job: job.name,
    runId: run.id, attempt: run.run_attempt, jobId: job.id, completedAt: job.completed_at,
    url: job.html_url ?? run.html_url, conclusion: hung ? 'timed_out' : job.conclusion,
    firstFailure: failed ? 'Step ' + failed.number + ': ' + failed.name : undefined,
  });
  console.log('AP-06: ' + job.name + ': ' + outcome);
}
