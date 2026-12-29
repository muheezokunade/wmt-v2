#!/usr/bin/env node
// AP-01 (#277): the WMT Engineering Readiness dashboard.
//
// One pinned issue whose body this script rewrites. Objective numbers come from GitHub itself:
// issues labelled `hardening` (by severity, beta-gate, ga-blocker, verified), open `check-failure`
// issues, the latest CI run and every other required check on main, and the latest run of every scheduled workflow. Judgement comes
// only from docs/engineering/readiness.json, which the Reviewer changes in a PR; nothing here
// computes a score.
//
//   node scripts/readiness/dashboard.mjs --dry-run   collect and print the body, write nothing
//   node scripts/readiness/dashboard.mjs --publish   also create or rewrite the issue and pin it
//
// Needs GITHUB_TOKEN and GITHUB_REPOSITORY. Writes to exactly one issue: the open one titled
// TITLE, carrying MARKER and opened by github-actions[bot].
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const TITLE = 'WMT Engineering Readiness';
export const MARKER = '<!-- wmt-readiness:v1 -->';
export const BOT = 'github-actions[bot]';
/**
 * The checks the `main` ruleset requires before a merge (AP-04, #278; docs/runbooks/go-live.md, step 11), and the
 * workflow each one is a job of. readiness.yml listens to both. Changing the ruleset means changing this list.
 */
export const REQUIRED = [
  { file: 'ci.yml', name: 'Type check, lint, test, build' },
  { file: 'race-tests.yml', name: 'Database gate' },
];
const SEVERITIES = ['P0', 'P1', 'P2'];
const UPDATED_PREFIX = '_Updated ';

/** Escape untrusted text (issue titles) for one Markdown table cell or list line. */
export function md(text) {
  return String(text ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/([|[\]`*_~])/g, '\\$1')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/@/g, '@​');
}

/** Check the Reviewer's judgement file. Throws with the field that is wrong. */
export function validateJudgement(value) {
  const fail = (field) => {
    throw new Error(`readiness.json: ${field}`);
  };
  if (!value || typeof value !== 'object') fail('must be an object');
  for (const key of ['score', 'target']) {
    if (typeof value[key] !== 'number' || !Number.isFinite(value[key]) || value[key] < 0 || value[key] > 100) {
      fail(`${key} must be a number from 0 to 100`);
    }
  }
  for (const key of ['beta', 'launch']) {
    if (typeof value.verdicts?.[key] !== 'string' || !value.verdicts[key].trim()) fail(`verdicts.${key} must be text`);
  }
  if (!Array.isArray(value.domains) || value.domains.length > 10) fail('domains must be a list of at most 10');
  value.domains.forEach((domain, i) => {
    if (typeof domain?.name !== 'string' || !domain.name.trim()) fail(`domains[${i}].name must be text`);
    if (domain.score !== null && (typeof domain.score !== 'number' || !Number.isFinite(domain.score))) {
      fail(`domains[${i}].score must be a number or null`);
    }
  });
  if (typeof value.evidence !== 'string' || !/^https:\/\/github\.com\//.test(value.evidence)) {
    fail('evidence must link to GitHub');
  }
  return value;
}

/** Count the hardening issues. `issues` are GitHub issue objects with pull requests already removed. */
export function summarize(issues) {
  const named = issues.map((issue) => ({
    number: issue.number,
    title: issue.title,
    state: issue.state,
    labels: (issue.labels ?? []).map((label) => (typeof label === 'string' ? label : label.name)),
  }));
  const has = (issue, label) => issue.labels.includes(label);
  const hardening = named.filter((issue) => has(issue, 'hardening'));
  const severity = (issue) => SEVERITIES.find((s) => has(issue, s)) ?? 'none';
  const bySeverity = {};
  for (const key of [...SEVERITIES, 'none']) {
    const rows = hardening.filter((issue) => severity(issue) === key);
    bySeverity[key] = {
      open: rows.filter((issue) => issue.state === 'open').length,
      closed: rows.filter((issue) => issue.state === 'closed').length,
    };
  }
  const gate = (label) => {
    const rows = hardening.filter((issue) => has(issue, label));
    return {
      total: rows.length,
      closed: rows.filter((issue) => issue.state === 'closed').length,
      verified: rows.filter((issue) => issue.state === 'closed' && has(issue, 'verified')).length,
      open: rows.filter((issue) => issue.state === 'open').sort((a, b) => a.number - b.number),
    };
  };
  const byNumber = (a, b) => a.number - b.number;
  return {
    hardening: {
      total: hardening.length,
      open: hardening.filter((issue) => issue.state === 'open').length,
      closed: hardening.filter((issue) => issue.state === 'closed').length,
      bySeverity,
    },
    openP0: hardening.filter((issue) => issue.state === 'open' && has(issue, 'P0')).sort(byNumber),
    beta: gate('beta-gate'),
    ga: gate('ga-blocker'),
    checkFailures: named.filter((issue) => issue.state === 'open' && has(issue, 'check-failure')).sort(byNumber),
  };
}

const ICON = { success: '✅', failure: '❌', timed_out: '❌', startup_failure: '❌', action_required: '⚠️', cancelled: '⚪', skipped: '⚪', neutral: '⚪' };
const icon = (conclusion) => (conclusion ? `${ICON[conclusion] ?? '⚠️'} ${conclusion}` : '⏳ no finished run yet');
const day = (iso) => (iso ? String(iso).replace('T', ' ').replace(/:\d\d(\.\d+)?Z$/, ' UTC') : '');
const link = (text, url) => (url ? `[${text}](${url})` : text);
const issueLine = (issue) => `- #${issue.number} ${md(issue.title)}`;

/** Render the issue body. Pure: everything comes in as arguments. */
export function render({ judgement, summary, ci, scheduled, updatedAt, runUrl }) {
  const lines = [MARKER, `# ${TITLE}`, ''];
  lines.push('This issue is rewritten by the Engineering readiness workflow. Please don’t edit it by hand: change the labels on the issues, or `docs/engineering/readiness.json` in a PR.', '');

  lines.push('## Verdict (Reviewer’s judgement)', '');
  lines.push(`| Score | Target | Beta | 1 Jan launch |`, `|---|---|---|---|`);
  lines.push(`| **${judgement.score}** | ${judgement.target} | ${md(judgement.verdicts.beta)} | ${md(judgement.verdicts.launch)} |`, '');
  if (judgement.domains.length) {
    lines.push('| Domain | Score |', '|---|---|');
    for (const domain of judgement.domains) lines.push(`| ${md(domain.name)} | ${domain.score ?? 'not set yet'} |`);
    lines.push('');
  }
  if (judgement.domains.length < 10 || judgement.domains.some((domain) => domain.score === null)) {
    lines.push('The 10 domain scores from the audit are not all set yet. The Reviewer adds them in a PR that links the evidence.', '');
  }
  lines.push(`Evidence: ${judgement.evidence}`, '');

  const h = summary.hardening;
  lines.push('## Hardening issues', '');
  lines.push('| Severity | Open | Closed |', '|---|---|---|');
  for (const key of [...SEVERITIES, 'none']) {
    const row = h.bySeverity[key];
    if (key === 'none' && row.open + row.closed === 0) continue;
    lines.push(`| ${key === 'none' ? 'No severity' : key} | ${row.open} | ${row.closed} |`);
  }
  lines.push(`| **All** | **${h.open}** | **${h.closed}** |`, '');
  lines.push('| Gate | Closed | Verified | Total |', '|---|---|---|---|');
  lines.push(`| Beta gates (\`beta-gate\`) | ${summary.beta.closed} | ${summary.beta.verified} | ${summary.beta.total} |`);
  lines.push(`| Launch blockers (\`ga-blocker\`) | ${summary.ga.closed} | ${summary.ga.verified} | ${summary.ga.total} |`, '');
  lines.push(`**Open P0:** ${summary.openP0.length ? '' : 'none'}`);
  for (const issue of summary.openP0) lines.push(issueLine(issue));
  lines.push('', `**Open beta gates:** ${summary.beta.open.length ? '' : 'none'}`);
  for (const issue of summary.beta.open) lines.push(issueLine(issue));
  lines.push('');

  lines.push('## Failing checks (`check-failure`)', '');
  if (!summary.checkFailures.length) lines.push('None open.');
  for (const issue of summary.checkFailures) lines.push(issueLine(issue));
  lines.push('');

  lines.push('## CI on main', '');
  if (!ci?.run) {
    lines.push('No finished CI run on main yet.');
  } else {
    lines.push(`${link(`Latest run`, ci.run.html_url)} on \`${String(ci.run.head_sha ?? '').slice(0, 7)}\`, ${day(ci.run.updated_at)}: ${icon(ci.run.conclusion)}`, '');
  }
  // The other required checks have runs of their own, which can be on another commit than CI's latest.
  const checks = [
    ...(ci?.run ? ci.jobs.map((job) => ({ name: job.name, run: ci.run, job })) : []),
    ...(ci?.required ?? []),
  ];
  if (checks.length) {
    if (!ci?.run) lines.push('');
    lines.push('| Check | Result | Commit | When |', '|---|---|---|---|');
    for (const { name, run, job } of checks) {
      const commit = run?.head_sha ? `\`${String(run.head_sha).slice(0, 7)}\`` : '';
      lines.push(`| ${md(name)} | ${link(icon(job?.conclusion), job?.html_url)} | ${commit} | ${day(run?.updated_at)} |`);
    }
  }
  lines.push('');

  lines.push('## Scheduled checks', '');
  if (!scheduled.length) lines.push('No scheduled workflows.');
  else {
    lines.push('| Check | Latest result on main | When |', '|---|---|---|');
    for (const check of scheduled) {
      lines.push(`| ${md(check.name)} | ${link(icon(check.run?.conclusion), check.run?.html_url)} | ${day(check.run?.updated_at)} |`);
    }
  }
  lines.push('');

  lines.push('---', `${UPDATED_PREFIX}${day(updatedAt)}${runUrl ? ` by ${link('this run', runUrl)}` : ''}._`);
  return `${lines.join('\n')}\n`;
}

/** True when two bodies differ in more than the "Updated" line. */
export function changed(before, after) {
  const strip = (body) => String(body ?? '').split('\n').filter((line) => !line.startsWith(UPDATED_PREFIX)).join('\n').trimEnd();
  return strip(before) !== strip(after);
}

/** Workflows with a `schedule:` trigger (not this dashboard's own), read from the checkout, no API call. */
export function scheduledWorkflows(dir = '.github/workflows') {
  return readdirSync(dir)
    .filter((file) => /\.ya?ml$/.test(file))
    .map((file) => ({ file, text: readFileSync(join(dir, file), 'utf8') }))
    .filter(({ file, text }) => file !== 'readiness.yml' && /^\s*schedule:\s*$/m.test(text))
    .map(({ file, text }) => ({ file, name: (text.match(/^name:\s*(.+)$/m)?.[1] ?? file).trim().replace(/^['"]|['"]$/g, '') }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function client({ repo, token, fetchImpl = fetch }) {
  const base = 'https://api.github.com';
  async function call(method, path, body) {
    const response = await fetchImpl(`${base}${path}`, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
        'user-agent': 'wmt-readiness',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    if (!response.ok) throw new Error(`${method} ${path.split('?')[0]}: ${response.status} ${data?.message ?? ''}`.trim());
    return data;
  }
  return {
    get: (path) => call('GET', path),
    post: (path, body) => call('POST', path, body),
    patch: (path, body) => call('PATCH', path, body),
    graphql: async (query, variables) => {
      const data = await call('POST', '/graphql', { query, variables });
      if (data?.errors?.length) throw new Error(data.errors.map((e) => e.message).join('; '));
      return data.data;
    },
    async all(path) {
      const rows = [];
      for (let page = 1; page <= 20; page += 1) {
        const batch = await call('GET', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
        rows.push(...batch);
        if (batch.length < 100) return rows;
      }
      throw new Error(`${path}: more than 2,000 rows`);
    },
    repo,
  };
}

/** Everything the body needs, read from GitHub. Read-only. */
export async function collect(api, workflows) {
  const r = `/repos/${api.repo}`;
  const all = await api.all(`${r}/issues?state=all`);
  const issues = all.filter((issue) => !issue.pull_request);
  const latest = async (file) => {
    const runs = await api.get(`${r}/actions/workflows/${file}/runs?branch=main&status=completed&per_page=1`);
    const run = runs.workflow_runs?.[0] ?? null;
    return { run, jobs: run ? (await api.get(`${r}/actions/runs/${run.id}/jobs?per_page=100`)).jobs ?? [] : [] };
  };
  const { run, jobs } = await latest('ci.yml');
  const required = [];
  for (const { file, name } of REQUIRED.filter((check) => check.file !== 'ci.yml')) {
    const other = await latest(file);
    required.push({ name, run: other.run, job: other.jobs.find((job) => job.name === name) ?? null });
  }
  const scheduled = [];
  for (const workflow of workflows) {
    // A workflow that isn't on main yet (a new one in a PR) answers 404: it has no run to show.
    const runs = await api
      .get(`${r}/actions/workflows/${encodeURIComponent(workflow.file)}/runs?branch=main&status=completed&per_page=1`)
      .catch((error) => (/: 404\b/.test(error.message) ? { workflow_runs: [] } : Promise.reject(error)));
    scheduled.push({ ...workflow, run: runs.workflow_runs?.[0] ?? null });
  }
  return { issues, summary: summarize(issues), ci: { run, jobs, required }, scheduled };
}

/** Find the dashboard issue: open, our title and marker, opened by the Actions bot. */
export function findDashboard(issues) {
  return (
    issues
      .filter((issue) => !issue.pull_request && issue.state === 'open' && issue.title === TITLE)
      .filter((issue) => issue.user?.login === BOT && String(issue.body ?? '').startsWith(MARKER))
      .sort((a, b) => a.number - b.number)[0] ?? null
  );
}

/** Create or rewrite the issue, then make sure it is pinned. Returns what happened. */
export async function publish(api, issues, body) {
  const r = `/repos/${api.repo}`;
  let issue = findDashboard(issues);
  let action = 'unchanged';
  if (!issue) {
    issue = await api.post(`${r}/issues`, { title: TITLE, body });
    action = 'created';
  } else if (changed(issue.body, body)) {
    issue = await api.patch(`${r}/issues/${issue.number}`, { body });
    action = 'updated';
  }
  let pin = 'pinned';
  try {
    const [owner, name] = api.repo.split('/');
    const data = await api.graphql(
      'query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){issue(number:$number){id isPinned}}}',
      { owner, name, number: issue.number },
    );
    if (!data.repository.issue.isPinned) {
      await api.graphql('mutation($id:ID!){pinIssue(input:{issueId:$id}){issue{isPinned}}}', { id: data.repository.issue.id });
      pin = 'pinned now';
    }
  } catch (error) {
    pin = `not pinned (${error.message}); pin #${issue.number} once by hand`;
  }
  return { action, number: issue.number, url: issue.html_url, pin };
}

async function main(argv) {
  const mode = argv.includes('--publish') ? 'publish' : argv.includes('--dry-run') ? 'dry-run' : null;
  if (!mode) throw new Error('usage: dashboard.mjs --dry-run | --publish');
  const repo = process.env.GITHUB_REPOSITORY;
  const token = process.env.GITHUB_TOKEN;
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('GITHUB_REPOSITORY must be owner/name');
  if (!token) throw new Error('GITHUB_TOKEN is required');
  const judgement = validateJudgement(JSON.parse(readFileSync('docs/engineering/readiness.json', 'utf8')));
  const api = client({ repo, token });
  const data = await collect(api, scheduledWorkflows());
  const runUrl = process.env.GITHUB_RUN_ID ? `https://github.com/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}` : '';
  const body = render({ judgement, ...data, updatedAt: new Date().toISOString(), runUrl });
  process.stdout.write(body);
  if (mode === 'publish') {
    const result = await publish(api, data.issues, body);
    process.stderr.write(`readiness: issue #${result.number} ${result.action}, ${result.pin}\n`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`readiness: ${error.message}\n`);
    process.exit(1);
  });
}
