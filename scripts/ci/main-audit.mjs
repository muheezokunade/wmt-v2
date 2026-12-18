// CI-PRIVATE (#27, Reviewer 18 Dec 5:05pm): a private GitHub Free repository has no branch protection, so nothing stops a
// merge whose checks didn't pass. This audit is the free substitute: for every commit on main in the last 25 hours, the
// pull request it came from must have passed "Database gate" and "Type check, lint, test, build" on its last head.
// It also reports the checks private mode moved off pull requests when they failed on main: the gates gates-on-main.yml
// starts, the nightly browser run, th01-states and f01-local (ap06-report.yml doesn't watch those).
// Any problem opens (or adds to) one issue, which emails Muheez. Run by .github/workflows/main-audit.yml.
// Env: GITHUB_TOKEN, GITHUB_REPOSITORY, SINCE_HOURS (default 25). Reads commits, pull requests and check runs; writes
// only that one issue.

export const REQUIRED = ['Database gate', 'Type check, lint, test, build'];
export const TITLE = 'Main audit: a merge to main skipped a required check';

// What's wrong with one commit on main, given its pull requests and the check runs on each one's last head.
export function problemsFor(commit, pulls, checksByHead) {
  const merged = pulls.filter((p) => p.merged_at && p.base?.ref === 'main');
  if (merged.length === 0) return [`${short(commit.sha)} reached main without a merged pull request`];
  const out = [];
  for (const pr of merged) {
    const runs = checksByHead[pr.head.sha] ?? [];
    for (const name of REQUIRED) {
      // The newest attempt of each check decides (a re-run replaces a failed one).
      const latest = runs.filter((r) => r.name === name).sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)))[0];
      if (!latest) out.push(`#${pr.number} (${short(commit.sha)}): "${name}" never ran on its last head ${short(pr.head.sha)}`);
      else if (latest.conclusion !== 'success')
        out.push(`#${pr.number} (${short(commit.sha)}): "${name}" was ${latest.conclusion ?? latest.status} on its last head ${short(pr.head.sha)}`);
    }
  }
  return out;
}

export function issueBody(problems, sinceIso) {
  return [
    `@muheezokunade: since ${sinceIso}, these merges to \`main\` skipped a required check, or a check that now runs after the merge failed:`,
    '',
    ...problems.map((p) => `- ${p}`),
    '',
    'There is no branch protection on a private GitHub Free repository (docs/engineering/ci-private.md), so this daily audit is the',
    'check. Look at each one, and fix forward in a new pull request if anything is broken.',
  ].join('\n');
}

// Failed runs on main of the checks that private mode runs after the merge instead of on the pull request.
export function failedMovedRuns(runs, movedFiles) {
  return runs
    .filter((r) => r.head_branch === 'main' && movedFiles.includes(String(r.path).split('/').pop().split('@')[0]))
    .filter((r) => r.status === 'completed' && ['failure', 'timed_out', 'startup_failure'].includes(r.conclusion))
    .map((r) => `${r.name} failed on main (${short(r.head_sha)}, ${r.event}): ${r.html_url}`);
}

// The workflows private mode moved to main: every "# CI-PRIVATE: gate on main" workflow, plus the three others.
export function movedFiles(workflows) {
  return Object.entries(workflows)
    .filter(([f, src]) => src.includes('\n# CI-PRIVATE: gate on main') || ['e2e-local.yml', 'th01-states.yml', 'f01-local.yml'].includes(f))
    .map(([f]) => f)
    .sort();
}

const short = (sha) => String(sha).slice(0, 7);

async function main() {
  const repo = process.env.GITHUB_REPOSITORY;
  const token = process.env.GITHUB_TOKEN;
  const hours = Number(process.env.SINCE_HOURS || 25);
  if (!repo || !token) throw new Error('GITHUB_REPOSITORY and GITHUB_TOKEN are needed');
  const api = async (path, init = {}) => {
    const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(init.headers ?? {}) },
    });
    if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path}: ${res.status}`);
    return res.json();
  };
  const since = new Date(Date.now() - hours * 3600e3).toISOString();
  const commits = await api(`/commits?sha=main&since=${since}&per_page=100`);
  const problems = [];
  const checks = {};
  for (const c of commits) {
    const pulls = await api(`/commits/${c.sha}/pulls`);
    for (const pr of pulls) {
      if (!checks[pr.head.sha]) checks[pr.head.sha] = (await api(`/commits/${pr.head.sha}/check-runs?filter=all&per_page=100`)).check_runs;
    }
    problems.push(...problemsFor(c, pulls, checks));
  }
  const { readdirSync, readFileSync } = await import('node:fs');
  const wfs = Object.fromEntries(readdirSync('.github/workflows').filter((f) => f.endsWith('.yml')).map((f) => [f, readFileSync(`.github/workflows/${f}`, 'utf8')]));
  const runs = (await api(`/actions/runs?branch=main&created=%3E%3D${since}&per_page=100`)).workflow_runs;
  problems.push(...failedMovedRuns(runs, movedFiles(wfs)));
  console.log(`${commits.length} commit(s) on main since ${since}; ${problems.length} problem(s).`);
  if (problems.length === 0) return;
  for (const p of problems) console.log(`::warning::${p}`);
  const open = await api(`/issues?state=open&per_page=100`);
  const existing = open.find((i) => i.title === TITLE && !i.pull_request);
  const body = issueBody(problems, since);
  if (existing) await api(`/issues/${existing.number}/comments`, { method: 'POST', body: JSON.stringify({ body }) });
  else await api('/issues', { method: 'POST', body: JSON.stringify({ title: TITLE, body }) });
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((e) => { console.error(`::error::${e.message}`); process.exit(1); });
}
