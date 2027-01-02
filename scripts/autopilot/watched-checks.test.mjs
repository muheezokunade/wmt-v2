// @vitest-environment node
// AP-06 (#280): a check that runs on a timer can't fail in silence. From 22 to 29 December "A-06 capacity" failed every day
// and nobody was told: the reporter follows a list of checks by name, and five scheduled ones weren't on it. On the 29th its
// production half also hung until GitHub stopped it, which GitHub records as "cancelled", and the reporter ignored that.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, expect, it } from 'vitest';

const workflows = '.github/workflows';
const listener = readFileSync(`${workflows}/ap06-report.yml`, 'utf8');
const reporter = readFileSync('scripts/autopilot/report-workflow.mjs', 'utf8');
const watched = /workflows: \[(.*)\]/.exec(listener)[1].split(',').map((name) => name.trim());
const owned = [.../const owners = \{([\s\S]*?)\n\};/.exec(reporter)[1].matchAll(/(?:'([^']+)'|(\w+)): '(?:scale|jobs|payments|security)'/g)].map((m) => m[1] ?? m[2]);

it('AP-06: every workflow with a schedule is watched', () => {
  const scheduled = readdirSync(workflows).filter((file) => /\.ya?ml$/.test(file)).map((file) => readFileSync(join(workflows, file), 'utf8'))
    .filter((text) => /^ {2}schedule:/m.test(text)).map((text) => /^name:\s*(.+)$/m.exec(text)[1].replace(/^(['"])(.*)\1$/, '$2').trim());
  expect(scheduled.length).toBeGreaterThan(10);
  expect(scheduled.filter((name) => !watched.includes(name))).toEqual([]);
});

it('AP-06: every watched workflow has an owner, and exists', () => {
  expect([...owned].sort()).toEqual([...watched].sort());
  const names = readdirSync(workflows).map((file) => /^name:\s*(.+)$/m.exec(readFileSync(join(workflows, file), 'utf8'))?.[1].replace(/^(['"])(.*)\1$/, '$2').trim());
  expect(watched.filter((name) => !names.includes(name))).toEqual([]);
});

let dir;
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = undefined; });

/** Runs the reporter on a made-up run of A-06 whose one job was cancelled, with GitHub's note on that job. */
function report(note, notesStatus = 200, runName = 'A-06 capacity') {
  dir = mkdtempSync(join(tmpdir(), 'ap06-hung-'));
  const repo = 'muheezokunade/wmt-v2';
  const url = `https://github.com/${repo}/actions/runs/700`;
  const job = { id: 701, name: 'sample (production)', completed_at: '2026-12-29T14:01:01Z', conclusion: 'cancelled', html_url: `${url}/job/701`,
    steps: [{ name: 'Set up job', number: 1, conclusion: 'success' }, { name: 'Run actions/checkout@v4', number: 2, conclusion: 'cancelled' }] };
  writeFileSync(join(dir, 'event.json'), JSON.stringify({ repository: { full_name: repo }, workflow: { name: 'A-06 capacity' }, workflow_run: {
    name: runName, id: 700, run_attempt: 1, event: 'schedule', head_branch: 'main', head_repository: { full_name: repo },
    conclusion: 'cancelled', updated_at: '2026-12-29T14:01:02Z', html_url: url } }));
  writeFileSync(join(dir, 'api.mjs'), `
    import { writeFileSync } from 'node:fs';
    globalThis.fetch = async (url, options) => {
      if (url.includes('/attempts/1/jobs?')) return Response.json({ jobs: [${JSON.stringify(job)}] });
      if (url.includes('/check-runs/701/annotations')) return Response.json([{ message: ${JSON.stringify(note)} }], { status: ${notesStatus} });
      if (url.includes('/issues?')) return Response.json([]);
      if (url.endsWith('/issues') && options.method === 'POST') { writeFileSync(${JSON.stringify(join(dir, 'issue.json'))}, options.body); return Response.json({ number: 1 }, { status: 201 }); }
      throw new Error('Unexpected mocked API operation ' + url);
    };`);
  const result = spawnSync(process.execPath, ['--import', join(dir, 'api.mjs'), resolve('scripts/autopilot/report-workflow.mjs')],
    { env: { GITHUB_TOKEN: 'local-fixture', GITHUB_REPOSITORY: repo, GITHUB_EVENT_PATH: join(dir, 'event.json') }, encoding: 'utf8', timeout: 10_000 });
  const made = join(dir, 'issue.json');
  return { status: result.status, stderr: result.stderr, issue: existsSync(made) ? JSON.parse(readFileSync(made, 'utf8')) : null };
}

it('AP-06: a check that hung until GitHub stopped it opens an issue', () => {
  const { status, stderr, issue } = report('The job has exceeded the maximum execution time of 5m0s');
  expect(stderr).toBe('');
  expect(status).toBe(0);
  expect(issue.title).toBe('[check] A-06 capacity / sample (production)');
  expect(issue.body).toMatch(/Result: timed_out\nFirst failing step: Step 2: Run actions\/checkout@v4/);
});

it('AP-06: a check somebody cancelled, or a newer run replaced, opens none', () => {
  expect(report('The operation was canceled.')).toMatchObject({ status: 0, issue: null });
});

it('AP-06: when GitHub will not say why it was cancelled, the reporter itself fails', () => {
  expect(report('no', 403)).toMatchObject({ status: 1, issue: null });
});

it('AP-06: the reporter may read those notes', () => {
  expect(listener).toMatch(/^permissions:\n(?: {2}.+\n)* {2}checks: read\b/m);
});

it('AP-06: a workflow whose runs have their own names is still known by its own name', () => {
  const { status, stderr, issue } = report('The job has exceeded the maximum execution time of 5m0s', 200, 'A-06 capacity: by hand');
  expect(stderr).toBe('');
  expect(status).toBe(0);
  expect(issue.title).toBe('[check] A-06 capacity / sample (production)');
});
