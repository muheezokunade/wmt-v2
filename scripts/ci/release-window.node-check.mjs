// RELEASE-SAFETY (21 Dec): day pushes hold for the 23:10 release; URGENT, the schedule and dispatch go now.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decide } from './release-window.mjs';

test('a push in the day holds; at night it releases', () => {
  assert.equal(decide('push', '14', 'EXCUSED-2: excused days'), 'hold');
  assert.equal(decide('push', '06', 'x'), 'hold');
  assert.equal(decide('push', '22', 'x'), 'hold');
  assert.equal(decide('push', '23', 'x'), 'release');
  assert.equal(decide('push', '03', 'x'), 'release');
});

test('URGENT in the title, the nightly schedule and a manual release go at once', () => {
  assert.equal(decide('push', '14', "URGENT: 'Unable to preload CSS' after a deploy"), 'release');
  assert.equal(decide('push', '14', 'urgently needed'), 'hold');
  assert.equal(decide('schedule', '23', ''), 'release');
  assert.equal(decide('workflow_dispatch', '14', ''), 'release');
});

test('ONE-RELEASE: commits that change nothing the app or Workers are built from release nothing, day or night', () => {
  const scripts = ['scripts/oneoff/2026-12-25-look-up.sql', 'docs/runbooks/go-live.md', 'e2e/today.spec.ts', 'supabase/tests/database/x.test.sql'];
  assert.equal(decide('push', '23', 'One-off look-up', scripts), 'nothing');
  assert.equal(decide('push', '03', 'x', scripts), 'nothing');
  assert.equal(decide('schedule', '23', '', scripts), 'nothing');
  // One built file among them, and it's the usual rules.
  for (const built of ['src/routes/today/Today.tsx', 'public/manifest.webmanifest', 'workers/payments/src/renewals.ts',
    'supabase/migrations/20270222970000_x.sql', 'package-lock.json', 'vite.config.ts', 'index.html', 'scripts/build/carry-assets.mjs',
    'scripts/security/csp.ts', '.github/workflows/deploy.yml']) {
    assert.equal(decide('push', '23', 'x', [...scripts, built]), 'release', built);
    assert.equal(decide('push', '14', 'x', [...scripts, built]), 'hold', built);
    assert.equal(decide('schedule', '23', '', [...scripts, built]), 'release', built);
  }
  // A person's release, or production's commit unknown (no list), is as before.
  assert.equal(decide('workflow_dispatch', '14', '', scripts), 'release');
  assert.equal(decide('push', '23', 'x', null), 'release');
  assert.equal(decide('push', '23', 'x', []), 'release');
});

test('deploy.yml: the gate reads what changed since production and holds on "nothing"', () => {
  const text = readFileSync('.github/workflows/deploy.yml', 'utf8');
  assert.match(text, /release-gate\.mjs current-commit/);
  assert.match(text, /git diff --name-only "\$live" "\$GITHUB_SHA"/);
  assert.match(text, /CHANGED_FILES="\$RUNNER_TEMP\/changed-files" node scripts\/ci\/release-window\.mjs/);
  assert.match(text, /if \[ "\$window" = "nothing" \]; then[\s\S]*?HOLD=true/);
  // The nightly's "already live" check and the release gate's rollback are still there.
  assert.match(text, /Production already serves \$\{GITHUB_SHA\}; nothing new to release/);
  assert.match(text, /release-gate\.mjs guard/);
});

test('deploy.yml: every production step after the gate respects the hold', () => {
  const text = readFileSync('.github/workflows/deploy.yml', 'utf8');
  const gate = text.indexOf('Release window and database-first gate');
  const after = text.slice(text.indexOf('\n      - ', gate + 1));
  const steps = after.split('\n').filter((l) => /^\s+(- )?if: env\.HAS_CF == 'true'/.test(l) && !l.includes("== 'pull_request'"));
  assert.ok(steps.length >= 8);
  for (const line of steps) assert.ok(line.includes("env.HOLD != 'true'"), line);
  // Every step of the deploy job after the gate, with or without HAS_CF, skips while held (21 Dec: the build
  // steps had no condition and ran, then failed, on the first held run).
  const job = after.slice(0, after.search(/\n  [a-z][\w-]*:\s*\n/));
  for (const step of job.split(/\n\s+- /).slice(1)) {
    const name = step.split('\n')[0];
    if (/github\.event_name == 'pull_request'/.test(step)) continue;
    assert.ok(step.includes("env.HOLD != 'true'"), `step without the hold: ${name}`);
  }
  assert.match(text, /cron: '10 22 \* \* \*'/);
});
