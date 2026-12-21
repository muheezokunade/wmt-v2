// RELEASE-SAFETY (21 Dec): the previous version's files stay for pages still open; old carried files
// go after KEEP_DAYS; files the new build has are never carried.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEEP_DAYS, plan } from './carry-assets.mjs';

const now = Date.parse('2026-12-21T22:10:00Z');

test('carries the live version\'s files the new build does not have', () => {
  const { carry, carried } = plan(['assets/App-new.js', 'assets/shared.css'], { current: ['assets/App-old.js', 'assets/shared.css'] }, now);
  assert.deepEqual(carry, ['assets/App-old.js']);
  assert.equal(carried['assets/App-old.js'], new Date(now).toISOString());
});

test('keeps older carried files for a week, then drops them', () => {
  const fresh = new Date(now - (KEEP_DAYS - 1) * 86_400_000).toISOString();
  const stale = new Date(now - (KEEP_DAYS + 1) * 86_400_000).toISOString();
  const { carry } = plan(['assets/a.js'], { current: [], carried: { 'assets/fresh.js': fresh, 'assets/stale.js': stale } }, now);
  assert.deepEqual(carry, ['assets/fresh.js']);
});

test('nothing to carry on the first deploy, and only /assets paths are ever carried', () => {
  assert.deepEqual(plan(['assets/a.js'], null, now).carry, []);
  assert.deepEqual(plan(['assets/a.js'], { current: ['index.html', '../secret', 'assets/../../etc', 'assets/b.js'] }, now).carry, ['assets/b.js']);
});
