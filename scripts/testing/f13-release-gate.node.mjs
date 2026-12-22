// F-13 (#266): regression tests for the production release gate (scripts/release-gate.mjs), with
// Pages and the app faked. No network.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { guard, pagesApi, projectOrigin } from '../release-gate.mjs';

const PROJECT = 'wmt-v2';
// A throwaway value per run, so no literal looks like a credential.
const fakeToken = randomBytes(16).toString('hex');
const NEW = 'https://abc12345.wmt-v2.pages.dev/';
const shell = (asset) => `<!doctype html><div id="root"></div><script type="module" src="${asset}"></script>`;
/** A fake web: which origins serve a healthy app. */
function web(healthy) {
  return async (url) => {
    const u = new URL(String(url));
    if (!healthy.has(u.origin)) return new Response('broken', { status: 500 });
    if (u.pathname.startsWith('/assets/')) return new Response('export{}', { headers: { 'content-type': 'text/javascript' } });
    return new Response(shell('/assets/index-1.js'), { headers: { 'content-type': 'text/html' } });
  };
}
const fastRetry = { tries: 2, waitMs: 0, sleep: async () => {} };
function fakeApi() {
  const calls = [];
  return { calls, rollback: async (id) => { calls.push(id); } };
}

test('F-13: the gate accepts only this project\'s production address or an immutable deployment', () => {
  assert.equal(projectOrigin('https://wmt-v2.pages.dev/', PROJECT), 'https://wmt-v2.pages.dev');
  assert.equal(projectOrigin(NEW, PROJECT), 'https://abc12345.wmt-v2.pages.dev');
  for (const bad of ['https://evil.example/', 'http://wmt-v2.pages.dev/', 'https://wmt-v2.pages.dev/today', 'https://main.wmt-v2.pages.dev/', 'https://wmt-v2.pages.dev.evil.example/']) {
    assert.throws(() => projectOrigin(bad, PROJECT), /wmt-v2\.pages\.dev address/, bad);
  }
});

test('F-13: a healthy release passes and nothing is rolled back', async () => {
  const api = fakeApi();
  const result = await guard({ newUrl: NEW, previousId: 'dep-old', project: PROJECT, api, fetcher: web(new Set(['https://abc12345.wmt-v2.pages.dev', 'https://wmt-v2.pages.dev'])), retry: fastRetry });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(api.calls, []);
});

test('F-13: a broken release rolls production back to the previous deployment, timed, and re-checks', async () => {
  const api = fakeApi();
  const healthy = new Set();
  api.rollback = async (id) => { api.calls.push(id); healthy.add('https://wmt-v2.pages.dev'); };
  let clock = 0;
  const result = await guard({ newUrl: NEW, previousId: 'dep-old', project: PROJECT, api, fetcher: web(healthy), now: () => (clock += 4200), retry: fastRetry });
  assert.equal(result.ok, false);
  assert.match(result.reason, /HTTP 500/);
  assert.deepEqual(api.calls, ['dep-old']);
  assert.equal(result.rolledBackTo, 'dep-old');
  assert.equal(result.rollbackSeconds, 4.2);
  assert.equal(result.restored, true);
});

test('F-13: a rollback that doesn\'t bring production back is reported as not restored', async () => {
  const api = fakeApi();
  const result = await guard({ newUrl: NEW, previousId: 'dep-old', project: PROJECT, api, fetcher: web(new Set()), retry: fastRetry });
  assert.equal(result.restored, false);
  assert.deepEqual(api.calls, ['dep-old']);
});

test('F-13: the Pages API reads the live deployment and rolls back by id', async () => {
  const seen = [];
  const fetcher = async (url, init) => {
    seen.push(`${init.method} ${String(url).replace('https://api.cloudflare.com/client/v4/accounts/acct/pages/projects/wmt-v2', '')}`);
    return Response.json({ success: true, result: String(url).endsWith('/wmt-v2') ? { canonical_deployment: { id: 'dep-live' } } : {} });
  };
  const api = pagesApi({ token: fakeToken, account: 'acct', project: PROJECT, fetcher });
  assert.equal(await api.current(), 'dep-live');
  await api.rollback('dep-live');
  assert.deepEqual(seen, ['GET ', 'POST /deployments/dep-live/rollback']);
  const failing = pagesApi({ token: fakeToken, account: 'acct', project: PROJECT, fetcher: async () => Response.json({ success: false }, { status: 403 }) });
  await assert.rejects(failing.rollback('x'), /HTTP 403/);
});

// RELEASE-SAFETY (#661): the nightly release tries three times; a later try compares this with the commit it would release.
test('RELEASE-SAFETY: the Pages API reads the commit production serves, or nothing when Pages records none', async () => {
  const api = (result, status = 200) =>
    pagesApi({ token: fakeToken, account: 'acct', project: PROJECT, fetcher: async () => Response.json({ success: status === 200, result }, { status }) });
  const live = { canonical_deployment: { id: 'dep-live', deployment_trigger: { metadata: { commit_hash: '3f14ecb0' } } } };
  assert.equal(await api(live).currentCommit(), '3f14ecb0');
  // No commit recorded (an upload without --commit-hash) or no deployment yet: null, so the caller releases as usual.
  assert.equal(await api({ canonical_deployment: { id: 'dep-live' } }).currentCommit(), null);
  assert.equal(await api({}).currentCommit(), null);
  await assert.rejects(api(null, 500).currentCommit(), /HTTP 500/);
});
