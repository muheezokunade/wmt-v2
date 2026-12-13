// Red drill: the second push.
// F-13 (#266) follow-up: a newer push to main must never cancel a deploy that is still in its
// production smoke or rollback step. deploy.yml's concurrency queues runs on main (cancel only
// pull request previews), and the drill workflow that shows two quick pushes both finishing uses
// the very same rule. No network, no secrets.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/** The workflow-level `concurrency:` block of a workflow file, as { group, cancel }. */
export function topConcurrency(file) {
  const lines = readFileSync(file, 'utf8').split('\n');
  const start = lines.findIndex((line) => /^concurrency:\s*$/.test(line));
  assert.notEqual(start, -1, `${file} has no workflow-level concurrency block`);
  const block = [];
  for (const line of lines.slice(start + 1)) {
    if (!/^\s+\S/.test(line)) break;
    block.push(line.trim());
  }
  const value = (key) => block.find((line) => line.startsWith(`${key}:`))?.slice(key.length + 1).trim();
  return { group: value('group'), cancel: value('cancel-in-progress') };
}

/** What `cancel-in-progress` comes to for an event: true, false, or an expression we evaluate. */
export function cancels(cancel, event) {
  if (cancel === 'true') return true;
  if (cancel === 'false' || cancel === undefined) return false;
  const pr = cancel.match(/^\$\{\{\s*github\.event_name\s*==\s*'pull_request'\s*\}\}$/);
  assert.ok(pr, `unrecognised cancel-in-progress: ${cancel}`);
  return event === 'pull_request';
}

test('F-13: a push to main queues behind a running deploy instead of cancelling it', () => {
  const { group, cancel } = topConcurrency('.github/workflows/deploy.yml');
  assert.equal(group, 'deploy-${{ github.ref }}');
  assert.equal(cancels(cancel, 'push'), false, 'a newer push to main would cancel a deploy mid-gate');
});

test('F-13: pull request previews still cancel an older run of the same PR', () => {
  const { cancel } = topConcurrency('.github/workflows/deploy.yml');
  assert.equal(cancels(cancel, 'pull_request'), true);
});

test('F-13: no job in deploy.yml can be cancelled by a newer push to main', () => {
  const text = readFileSync('.github/workflows/deploy.yml', 'utf8');
  const jobLevel = [...text.matchAll(/^ {4}concurrency:\n((?: {6}.*\n)+)/gm)];
  for (const [, body] of jobLevel) {
    const cancel = body.match(/cancel-in-progress:\s*(.+)/)?.[1]?.trim();
    const group = body.match(/group:\s*(.+)/)?.[1] ?? '';
    // Job groups keyed on a pull request number never apply to a push to main.
    if (/pull_request\.number/.test(group)) continue;
    assert.equal(cancels(cancel, 'push'), false, `job concurrency ${group} cancels on push`);
  }
});

test('F-13: the queue drill uses the same rule as deploy.yml', () => {
  assert.equal(topConcurrency('.github/workflows/f13-deploy-queue.yml').cancel, topConcurrency('.github/workflows/deploy.yml').cancel);
});
