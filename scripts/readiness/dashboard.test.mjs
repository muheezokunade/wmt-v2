// AP-01 (#277): the readiness dashboard renders from fake data, writes only its own issue,
// and leaves the judgement to docs/engineering/readiness.json. No network, no token.
import { describe, expect, test } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BOT,
  MARKER,
  REQUIRED,
  TITLE,
  changed,
  collect,
  findDashboard,
  md,
  publish,
  render,
  scheduledWorkflows,
  summarize,
  validateJudgement,
} from './dashboard.mjs';

const issue = (number, title, state, labels, extra = {}) => ({ number, title, state, labels: labels.map((name) => ({ name })), ...extra });

const ISSUES = [
  issue(254, 'F-01 [P0] Load testing', 'open', ['hardening', 'P0', 'ga-blocker']),
  issue(257, 'F-04 [P0] Two coin spends', 'open', ['hardening', 'P0', 'beta-gate', 'ga-blocker']),
  issue(258, 'F-05 [P0] Chargeback', 'closed', ['hardening', 'P0', 'verified', 'ga-blocker']),
  issue(260, 'F-07 [P1] Monitoring', 'open', ['hardening', 'P1', 'beta-gate', 'ga-blocker']),
  issue(261, 'F-08 [P1] Disaster recovery', 'closed', ['hardening', 'P1', 'beta-gate', 'ga-blocker']),
  issue(275, 'F-22 [P1] Second audit', 'closed', ['hardening', 'P1', 'verified', 'ga-blocker']),
  issue(276, 'F-23 [P2] Docs tidy', 'open', ['hardening', 'P2']),
  issue(280, 'AP-06 check failed: Backups', 'open', ['check-failure']),
  issue(281, 'A bug, not hardening', 'open', ['bug', 'P0']),
];

const JUDGEMENT = {
  score: 64.5,
  target: 90,
  verdicts: { beta: 'CONDITIONAL GO', launch: 'NO-GO' },
  evidence: 'https://github.com/muheezokunade/wmt-v2/issues/277',
  domains: [],
};

const CI = {
  run: { id: 9, html_url: 'https://github.com/o/r/actions/runs/9', head_sha: 'abcdef1234', conclusion: 'success', updated_at: '2026-12-13T14:00:05Z' },
  jobs: [
    { name: 'Type check, lint, test, build', conclusion: 'success', html_url: 'https://github.com/o/r/actions/runs/9/job/1' },
    { name: 'End-to-end', conclusion: 'failure', html_url: 'https://github.com/o/r/actions/runs/9/job/2' },
  ],
};

const GATE = { name: 'Database gate', run: { head_sha: '1234567890', updated_at: '2026-12-13T14:20:05Z' }, job: { conclusion: 'failure', html_url: 'https://github.com/o/r/actions/runs/11/job/1' } };

const SCHEDULED = [
  { name: 'Backups', file: 'backups.yml', run: { conclusion: 'failure', html_url: 'https://github.com/o/r/actions/runs/7', updated_at: '2026-12-13T03:00:00Z' } },
  { name: 'Retention', file: 'retention.yml', run: null },
];

const body = (overrides = {}) =>
  render({ judgement: JUDGEMENT, summary: summarize(ISSUES), ci: CI, scheduled: SCHEDULED, updatedAt: '2026-12-13T15:00:00Z', runUrl: '', ...overrides });

describe('AP-01: counts come from the issue labels', () => {
  test('AP-01: hardening issues by severity, open and closed', () => {
    const s = summarize(ISSUES);
    expect(s.hardening).toEqual({
      total: 7,
      open: 4,
      closed: 3,
      bySeverity: { P0: { open: 2, closed: 1 }, P1: { open: 1, closed: 2 }, P2: { open: 1, closed: 0 }, none: { open: 0, closed: 0 } },
    });
  });

  test('AP-01: beta gates and launch blockers count closed and verified out of total', () => {
    const s = summarize(ISSUES);
    expect([s.beta.closed, s.beta.verified, s.beta.total]).toEqual([1, 0, 3]);
    expect([s.ga.closed, s.ga.verified, s.ga.total]).toEqual([3, 2, 6]);
    expect(s.beta.open.map((i) => i.number)).toEqual([257, 260]);
    expect(s.openP0.map((i) => i.number)).toEqual([254, 257]);
  });

  test('AP-01: open check-failure issues are listed, labels outside hardening are not counted', () => {
    const s = summarize(ISSUES);
    expect(s.checkFailures.map((i) => i.number)).toEqual([280]);
    expect(s.openP0.map((i) => i.number)).not.toContain(281);
  });
});

describe('AP-01: the issue body', () => {
  test('AP-01: shows the Reviewer’s verdict and the computed tables', () => {
    const text = body();
    expect(text.startsWith(`${MARKER}\n# ${TITLE}\n`)).toBe(true);
    expect(text).toContain('| **64.5** | 90 | CONDITIONAL GO | NO-GO |');
    expect(text).toContain('| P0 | 2 | 1 |');
    expect(text).toContain('| **All** | **4** | **3** |');
    expect(text).toContain('| Beta gates (`beta-gate`) | 1 | 0 | 3 |');
    expect(text).toContain('| Launch blockers (`ga-blocker`) | 3 | 2 | 6 |');
    expect(text).toContain('- #280 AP-06 check failed: Backups');
    expect(text).toContain('[Latest run](https://github.com/o/r/actions/runs/9) on `abcdef1`');
    expect(text).toContain('| End-to-end | [❌ failure](https://github.com/o/r/actions/runs/9/job/2) |');
    expect(text).toContain('| Backups | [❌ failure](https://github.com/o/r/actions/runs/7) | 2026-12-13 03:00 UTC |');
    expect(text).toContain('| Retention | ⏳ no finished run yet |  |');
    expect(text).toContain('The 10 domain scores from the audit are not all set yet.');
  });

  test('AP-01: every required check has its own row, with the commit it ran on, and a missing one says so', () => {
    const text = body({ ci: { ...CI, required: [GATE, { name: 'Another gate', run: null, job: null }] } });
    expect(text).toContain('| Check | Result | Commit | When |');
    expect(text).toContain('| Type check, lint, test, build | [✅ success](https://github.com/o/r/actions/runs/9/job/1) | `abcdef1` | 2026-12-13 14:00 UTC |');
    expect(text).toContain('| Database gate | [❌ failure](https://github.com/o/r/actions/runs/11/job/1) | `1234567` | 2026-12-13 14:20 UTC |');
    expect(text).toContain('| Another gate | ⏳ no finished run yet |  |  |');
  });

  test('AP-01: a required check still shows when CI itself has no finished run', () => {
    const text = body({ ci: { run: null, jobs: [], required: [GATE] } });
    expect(text).toContain('No finished CI run on main yet.');
    expect(text).toContain('| Database gate | [❌ failure]');
  });

  test('AP-01: domain scores appear only as the Reviewer wrote them', () => {
    const domains = [{ name: 'Payments', score: 6.5 }, { name: 'Jobs', score: null }];
    const text = body({ judgement: { ...JUDGEMENT, domains } });
    expect(text).toContain('| Payments | 6.5 |');
    expect(text).toContain('| Jobs | not set yet |');
  });

  test('AP-01: issue titles cannot break the table, add links or mention people', () => {
    expect(md('a | b [x](http://e) <img> @someone\nnext')).toBe('a \\| b \\[x\\](http://e) &lt;img&gt; @​someone next');
    const hostile = [issue(300, 'P0 | @team <script>', 'open', ['hardening', 'P0'])];
    const text = render({ judgement: JUDGEMENT, summary: summarize(hostile), ci: { run: null, jobs: [] }, scheduled: [], updatedAt: '2026-12-13T15:00:00Z' });
    expect(text).toContain('- #300 P0 \\| @​team &lt;script&gt;');
    expect(text).not.toContain('<script>');
    expect(text).toContain('No finished CI run on main yet.');
  });

  test('AP-01: only the "Updated" line changing is not a change', () => {
    expect(changed(body(), body({ updatedAt: '2026-12-14T03:00:00Z' }))).toBe(false);
    expect(changed(body(), body({ summary: summarize(ISSUES.slice(1)) }))).toBe(true);
  });
});

describe('AP-01: the judgement file', () => {
  test('AP-01: the checked-in readiness.json is valid and holds the audit numbers', () => {
    const file = validateJudgement(JSON.parse(readFileSync('docs/engineering/readiness.json', 'utf8')));
    expect([file.score, file.target, file.verdicts.beta, file.verdicts.launch]).toEqual([64.5, 90, 'CONDITIONAL GO', 'NO-GO']);
  });

  test('AP-01: a bad judgement file fails the run instead of publishing wrong numbers', () => {
    expect(() => validateJudgement({ ...JUDGEMENT, score: '64.5' })).toThrow(/score/);
    expect(() => validateJudgement({ ...JUDGEMENT, verdicts: { beta: 'GO' } })).toThrow(/verdicts.launch/);
    expect(() => validateJudgement({ ...JUDGEMENT, domains: [{ name: 'x', score: 'high' }] })).toThrow(/domains\[0\]/);
    expect(() => validateJudgement({ ...JUDGEMENT, evidence: 'see chat' })).toThrow(/evidence/);
  });
});

describe('AP-01: GitHub reads and the one write', () => {
  function fakeApi(responses) {
    const calls = [];
    return {
      calls,
      repo: 'o/r',
      async get(path) {
        calls.push(['GET', path]);
        return responses.get(path);
      },
      async all(path) {
        calls.push(['ALL', path]);
        return responses.all(path);
      },
      async post(path, payload) {
        calls.push(['POST', path, payload]);
        return { number: 400, html_url: 'https://github.com/o/r/issues/400', ...payload };
      },
      async patch(path, payload) {
        calls.push(['PATCH', path, payload]);
        return { number: Number(path.split('/').pop()), html_url: 'u', ...payload };
      },
      async graphql(query) {
        calls.push(['GRAPHQL', query.slice(0, 8)]);
        if (responses.graphqlError) throw new Error(responses.graphqlError);
        return query.startsWith('query') ? { repository: { issue: { id: 'I_1', isPinned: responses.pinned ?? false } } } : {};
      },
    };
  }

  test('AP-01: collect drops pull requests, reads CI and each scheduled workflow on main, and a workflow not on main has no run', async () => {
    const api = fakeApi({
      all: () => [...ISSUES, { number: 355, title: 'PR', state: 'open', labels: [{ name: 'hardening' }], pull_request: {} }],
      get: (path) => {
        if (path.includes('new.yml')) throw new Error('GET /repos/o/r/actions/workflows/new.yml/runs: 404 Not Found');
        return path.includes('/jobs') ? { jobs: CI.jobs } : path.includes('ci.yml') ? { workflow_runs: [CI.run] } : { workflow_runs: [] };
      },
    });
    const data = await collect(api, [{ name: 'Backups', file: 'backups.yml' }, { name: 'New', file: 'new.yml' }]);
    expect(data.summary.hardening.total).toBe(7);
    expect(data.ci.jobs).toHaveLength(2);
    expect(data.scheduled).toEqual([{ name: 'Backups', file: 'backups.yml', run: null }, { name: 'New', file: 'new.yml', run: null }]);
    expect(api.calls.filter(([method]) => method !== 'GET' && method !== 'ALL')).toEqual([]);
    expect(api.calls.map(([, path]) => path)).toContain('/repos/o/r/actions/workflows/backups.yml/runs?branch=main&status=completed&per_page=1');
  });

  test('AP-01: the required checks outside CI are read from their own workflow on main', async () => {
    const api = fakeApi({
      all: () => ISSUES,
      get: (path) => {
        if (path.includes('race-tests.yml')) return { workflow_runs: [{ id: 11, head_sha: '1234567890', updated_at: '2026-12-13T14:20:05Z' }] };
        if (path.includes('/runs/11/jobs')) return { jobs: [{ name: 'Something else', conclusion: 'success' }, { name: 'Database gate', ...GATE.job }] };
        return path.includes('/jobs') ? { jobs: CI.jobs } : path.includes('ci.yml') ? { workflow_runs: [CI.run] } : { workflow_runs: [] };
      },
    });
    const { ci } = await collect(api, []);
    expect(ci.required).toHaveLength(1);
    expect(ci.required[0]).toMatchObject(GATE);
    expect(api.calls.map(([, path]) => path)).toContain('/repos/o/r/actions/workflows/race-tests.yml/runs?branch=main&status=completed&per_page=1');
  });

  test('AP-01: each required check is a job in the workflow it is read from, and that workflow refreshes this page', () => {
    expect(REQUIRED.map((check) => check.name)).toEqual(['Type check, lint, test, build', 'Database gate']);
    const refresh = readFileSync('.github/workflows/readiness.yml', 'utf8').match(/workflows:\s*\[(.+)\]/)[1].split(',').map((name) => name.trim());
    for (const { file, name } of REQUIRED) {
      const text = readFileSync(join('.github/workflows', file), 'utf8');
      expect(text, `${file} has the job`).toContain(`\n    name: ${name}\n`);
      expect(refresh, `readiness.yml listens to ${file}`).toContain(text.match(/^name:\s*(.+)$/m)[1].trim());
    }
  });

  test('AP-01: only the bot’s own open issue is rewritten, never a look-alike', () => {
    const lookalike = { number: 390, title: TITLE, state: 'open', body: `${MARKER}\nmine`, user: { login: 'someone' } };
    const closed = { number: 391, title: TITLE, state: 'closed', body: MARKER, user: { login: BOT } };
    const ours = { number: 392, title: TITLE, state: 'open', body: `${MARKER}\nold`, user: { login: BOT } };
    expect(findDashboard([lookalike, closed])).toBeNull();
    expect(findDashboard([lookalike, closed, ours])?.number).toBe(392);
  });

  test('AP-01: creates and pins the issue when none exists, then edits only on a real change', async () => {
    const created = fakeApi({});
    const first = await publish(created, ISSUES, body());
    expect(first).toMatchObject({ action: 'created', number: 400, pin: 'pinned now' });
    expect(created.calls.filter(([m]) => m === 'POST')).toEqual([['POST', '/repos/o/r/issues', { title: TITLE, body: body() }]]);

    const existing = { number: 392, title: TITLE, state: 'open', body: body(), user: { login: BOT }, html_url: 'u' };
    const same = fakeApi({ pinned: true });
    expect(await publish(same, [existing], body({ updatedAt: '2026-12-14T03:00:00Z' }))).toMatchObject({ action: 'unchanged', pin: 'pinned' });
    expect(same.calls.some(([m]) => m === 'PATCH' || m === 'POST')).toBe(false);

    const moved = fakeApi({ pinned: true });
    const next = body({ summary: summarize(ISSUES.slice(1)) });
    expect(await publish(moved, [existing], next)).toMatchObject({ action: 'updated', number: 392 });
    expect(moved.calls.find(([m]) => m === 'PATCH')).toEqual(['PATCH', '/repos/o/r/issues/392', { body: next }]);
  });

  test('AP-01: a refused pin is reported, not fatal', async () => {
    const api = fakeApi({ graphqlError: 'Resource not accessible by integration' });
    const result = await publish(api, [], body());
    expect(result.action).toBe('created');
    expect(result.pin).toBe('not pinned (Resource not accessible by integration); pin #400 once by hand');
  });

  test('AP-01: scheduled checks are found from the workflow files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ap01-'));
    writeFileSync(join(dir, 'a.yml'), 'name: Backups\non:\n  schedule:\n    - cron: "0 3 * * *"\n');
    writeFileSync(join(dir, 'b.yml'), "name: 'CI'\non:\n  push:\n");
    writeFileSync(join(dir, 'c.yaml'), 'on:\n  schedule:\n    - cron: "0 4 * * *"\n');
    writeFileSync(join(dir, 'notes.md'), 'schedule:\n');
    writeFileSync(join(dir, 'readiness.yml'), 'name: Engineering readiness\non:\n  schedule:\n    - cron: "17 2 * * *"\n');
    expect(scheduledWorkflows(dir)).toEqual([{ file: 'a.yml', name: 'Backups' }, { file: 'c.yaml', name: 'c.yaml' }]);
  });
});
