// WORKERS-WINDOW (22 Dec): a merge never puts a Worker on production by itself; the app's release does it for the files
// Worker, and names every other production Worker whose code has changed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WORKERS, commitOf, stateOf, report } from './workers-changed.mjs';

const A = 'a'.repeat(40), B = 'b'.repeat(40);
const trees = { [A]: { 'workers/quran': '1', 'workers/shared': '1' }, [B]: { 'workers/quran': '2', 'workers/shared': '1' } };
const tree = (sha, path) => trees[sha]?.[path] ?? null;
const quran = { name: 'quran', paths: ['workers/quran', 'workers/shared'] };

test('the deployed commit is read from the deploy message, on the deployment or its version', () => {
  assert.equal(commitOf({ annotations: { 'workers/message': `commit ${A}` } }), A);
  assert.equal(commitOf({ annotations: {} }, { annotations: { 'workers/message': `commit ${B}` } }), B);
  assert.equal(commitOf({ annotations: { 'workers/message': 'Automatic deployment on upload.' } }), null);
  assert.equal(commitOf(undefined, undefined), null);
});

test('changed means the folder differs, not that a commit is newer', () => {
  assert.equal(stateOf(quran, A, A, tree), 'same');
  assert.equal(stateOf(quran, A, B, tree), 'changed');
  assert.equal(stateOf(quran, null, B, tree), 'unknown'); // deployed before the stamp
  assert.equal(stateOf(quran, 'c'.repeat(40), B, tree), 'unknown'); // a commit this repo doesn't have
});

test('the files Worker is released with the app when it changed or can’t be told; the others are named, never deployed', () => {
  const r = report([{ name: 'files', state: 'changed' }, { name: 'quran', state: 'changed' }, { name: 'payments', state: 'same' }, { name: 'notify', state: 'unknown' }, { name: 'registration', state: 'absent' }]);
  assert.equal(r.releaseFiles, true);
  assert.deepEqual(r.warn.map((w) => w.match(/step (\w+)/)?.[1]), ['quran', 'notify']);
  assert.equal(report([{ name: 'files', state: 'unknown' }]).releaseFiles, true);
  assert.equal(report([{ name: 'files', state: 'same' }]).releaseFiles, false);
  // Nothing on production by that name: a first deploy is a person's decision.
  assert.equal(report([{ name: 'files', state: 'absent' }]).releaseFiles, false);
});

test('every Worker with a production deploy is listed, with the code it is built from', () => {
  // SALAH-QUEUE: notify deploys the config scripts/workers/notify-config.sh prints ("$notify_config").
  const live = readFileSync('.github/workflows/go-live.yml', 'utf8').match(/deploy --config (workers\/\w+\/wrangler\.toml|"\$\w+_config") --env production/g)
    .map((m) => m.match(/workers\/(\w+)/)?.[1] ?? m.match(/\$(\w+)_config/)[1]);
  assert.deepEqual(WORKERS.map((w) => w.name).sort(), ['files', ...live].sort());
  for (const w of WORKERS) assert.ok(w.paths.includes(`workers/${w.name}`) && w.paths.includes('workers/shared'), w.name);
});

test('every deploy to production is stamped with its commit', () => {
  for (const file of ['go-live.yml', 'workers.yml']) {
    const text = readFileSync(`.github/workflows/${file}`, 'utf8');
    for (const line of text.split('\n').filter((l) => /wrangler@\S+ deploy --config (workers\/\w+\/wrangler\.toml|"\$\w+_config") --env (production|\$\{\{ matrix\.target)/.test(l))) assert.match(line, /--message "commit \$/, `${file}: ${line.trim()}`);
  }
});

test('workers.yml: a merge deploys to staging only; production needs the release or a person', () => {
  const text = readFileSync('.github/workflows/workers.yml', 'utf8');
  const targets = [...text.matchAll(/target: (\$\{\{.*\}\})/g)].map((m) => m[1]);
  assert.equal(targets.length, 3); // files, payments, coach
  for (const t of targets) assert.match(t, /github\.event_name != 'workflow_dispatch' && '\["staging"\]'/);
  assert.doesNotMatch(text, /'\["staging"\]'\) \|\| fromJSON\('\["staging","production"\]'\)/);
});

test('deploy.yml: the Workers follow a finished release, never a pull request or a held run', () => {
  const text = readFileSync('.github/workflows/deploy.yml', 'utf8');
  const job = text.slice(text.indexOf('\n  workers:'));
  assert.match(job, /needs: deploy/);
  assert.match(job, /if: github\.event_name != 'pull_request' && needs\.deploy\.outputs\.released == 'true'/);
  assert.match(text, /released: \$\{\{ steps\.deploy\.outcome == 'success' \}\}/);
  assert.match(job, /actions: write/);
  // If it fails, no later run repeats it: the error says how to start it by hand, with the commit.
  assert.match(job, /if: failure\(\)\n\s+run: echo "::error::.*target production, commit \$\{GITHUB_SHA\}/);
});
