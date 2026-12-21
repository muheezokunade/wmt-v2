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

test('deploy.yml: every production step after the gate respects the hold', () => {
  const text = readFileSync('.github/workflows/deploy.yml', 'utf8');
  const gate = text.indexOf('Release window and database-first gate');
  const after = text.slice(text.indexOf('\n      - ', gate + 1));
  const steps = after.split('\n').filter((l) => /^\s+(- )?if: env\.HAS_CF == 'true'/.test(l) && !l.includes("== 'pull_request'"));
  assert.ok(steps.length >= 8);
  for (const line of steps) assert.ok(line.includes("env.HOLD != 'true'"), line);
  assert.match(text, /cron: '10 22 \* \* \*'/);
});
