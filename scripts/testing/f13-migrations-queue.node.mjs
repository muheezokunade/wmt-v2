// F-13 (#266): a merged migration must reach staging. On 15 Dec main's "Apply migrations" job for
// #405 was cancelled while it waited its turn: GitHub keeps only the newest pending job in a
// concurrency group, and a pull request's read-only "Dry run against staging" used the same group
// (db-staging), so the next PR to arrive replaced main's apply (run 49516157458). The apply job's
// group must be one that no pull-request job can join. No network, no secrets.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/** Each job in a workflow file as { name, if, group }, read line by line (no YAML library here). */
export function jobs(file) {
  const lines = readFileSync(file, 'utf8').split('\n');
  const start = lines.findIndex((line) => /^jobs:\s*$/.test(line));
  assert.notEqual(start, -1, `${file} has no jobs`);
  const out = [];
  let job;
  let key;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    const id = line.match(/^ {2}([\w-]+):\s*$/);
    if (id) {
      job = { id: id[1], if: '', group: undefined };
      out.push(job);
      key = undefined;
      continue;
    }
    if (!job) continue;
    const field = line.match(/^ {4}([\w-]+):\s*(.*)$/);
    if (field) {
      key = field[1];
      if (key === 'if') job.if = field[2];
      continue;
    }
    if (key === 'if' && /^ {6}/.test(line)) job.if += ` ${line.trim()}`;
    const group = line.match(/^ {6}group:\s*(.+)$/);
    if (key === 'concurrency' && group) job.group = group[1].trim();
    const cancel = line.match(/^ {6}cancel-in-progress:\s*(.+)$/);
    if (key === 'concurrency' && cancel) job.cancel = cancel[1].trim();
  }
  return out;
}

/** The group a job joins for an event, evaluating the one expression migrations.yml uses. */
export function groupFor(group, event) {
  if (group === undefined) return undefined;
  return group.replace(/\$\{\{\s*github\.event_name == 'workflow_dispatch' && inputs\.target \|\| '([\w-]+)'\s*\}\}/,
    (_, fallback) => (event === 'workflow_dispatch' ? '<target>' : fallback));
}

/** Can this job run for a pull request? */
const runsOnPullRequest = (job) => job.if === '' || job.if.includes("'pull_request'");

test('F-13 migrations queue: main\'s apply job has a concurrency group of its own', () => {
  const all = jobs('.github/workflows/migrations.yml');
  const apply = all.find((job) => job.id === 'apply');
  assert.ok(apply, 'migrations.yml has an apply job');
  const applyGroup = groupFor(apply.group, 'push');
  assert.equal(applyGroup, 'db-staging', 'main\'s apply runs one at a time per database');
  for (const job of all.filter((j) => j.id !== 'apply' && runsOnPullRequest(j))) {
    assert.notEqual(groupFor(job.group, 'pull_request'), applyGroup,
      `${job.id} runs on pull requests in ${applyGroup}, so a new PR can cancel main's pending apply`);
  }
});

test('F-13 migrations queue: a new apply never cancels one that is running', () => {
  const apply = jobs('.github/workflows/migrations.yml').find((job) => job.id === 'apply');
  assert.equal(apply.cancel, 'false');
});
