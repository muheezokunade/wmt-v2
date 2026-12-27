// RELEASE-SAFETY (21 Dec): the previous version's files stay for pages still open; old carried files
// go after KEEP_DAYS; files the new build has are never carried.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEEP_DAYS, download, each, plan } from './carry-assets.mjs';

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

test('too many files: the live version\'s always, then the newest of the older ones', () => {
  const day = (n) => new Date(now - n * 86_400_000).toISOString();
  const { carry } = plan(['assets/a.js'], {
    current: ['assets/live.js'],
    carried: { 'assets/three.js': day(3), 'assets/one.js': day(1), 'assets/two.js': day(2), 'assets/odd.js': 'not a date' },
  }, now, 4);
  assert.deepEqual(carry, ['assets/live.js', 'assets/one.js', 'assets/two.js']);
});

test('every file is fetched once, never more than so many at a time', async () => {
  let running = 0;
  let most = 0;
  const seen = [];
  await each(Array.from({ length: 25 }, (_, i) => i), 4, async (i) => {
    running += 1;
    most = Math.max(most, running);
    await new Promise((done) => setTimeout(done, 2));
    seen.push(i);
    running -= 1;
  });
  assert.equal(most, 4);
  assert.deepEqual(seen.sort((a, b) => a - b), Array.from({ length: 25 }, (_, i) => i));
  await each([], 4, async () => assert.fail('nothing to do'));
});

test('a line that drops is tried again; a file the host no longer has isn\'t kept', async () => {
  let calls = 0;
  const file = await download('https://x/assets/a.js', async () => {
    calls += 1;
    if (calls === 1) throw new Error('socket hang up');
    return new Response('code', { status: 200, headers: { 'content-type': 'text/javascript' } });
  });
  assert.equal(String(file), 'code');
  assert.equal(calls, 2);
  assert.equal(await download('https://x/assets/gone.js', async () => new Response('<html>', { headers: { 'content-type': 'text/html' } })), null);
  assert.equal(await download('https://x/assets/gone.js', async () => new Response('', { status: 404 })), null);
});
