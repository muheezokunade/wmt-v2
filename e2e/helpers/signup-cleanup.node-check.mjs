import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const cleanup = fileURLToPath(new URL('../cleanup-signup.mjs', import.meta.url));
const marker = 'r12345a2';
const fixture = (suffix, index) => ({
  email: `qa-signup+${marker}${suffix}-abc123@example.test`,
  userId: `123e4567-e89b-12d3-a456-42661417400${index}`,
});
const users = ['', 'm', 'f', 'q'].map(fixture);
const manifest = {
  ...users[0], invite: `qa-signup-${marker}-bbbbbbbbbbbb`, moved: users[1],
  family: { member: users[2], quiet: users[3] },
};

function run(t, scenario, target = 'ymyijyrbcnudogecvacd', manifestOverride = manifest) {
  const dir = mkdtempSync(join(tmpdir(), 'wmt-mock-cleanup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'e2e/.auth'), { recursive: true });
  writeFileSync(join(dir, 'e2e/.auth/signup.json'), JSON.stringify(manifestOverride));
  const logPath = join(dir, 'calls.jsonl');
  writeFileSync(logPath, '');
  const preload = join(dir, 'mock.mjs');
  writeFileSync(preload, `
    import { appendFileSync } from 'node:fs';
    const users = ${JSON.stringify(users)};
    const settings = ${JSON.stringify(scenario)};
    let step = 0;
    globalThis.fetch = async (url, { method = 'GET' } = {}) => {
      const id = new URL(url).pathname.split('/').at(-1);
      appendFileSync(${JSON.stringify(logPath)}, JSON.stringify([method, id]) + '\\n');
      const user = users.find(x => x.userId === id);
      if (!user) throw new Error('Unexpected mocked fixture');
      const state = settings[step++];
      if (state === 'network') throw new Error('Mocked network failure');
      if (state === 'wrong') return Response.json({ id, email: 'other@example.test' });
      if (typeof state === 'number') return new Response(null, { status: state });
      return Response.json({ id, email: user.email });
    };
  `);
  // Deliberately omit parent environment (including any credential variables).
  const result = spawnSync(process.execPath, ['--import', preload, cleanup], {
    cwd: dir,
    env: {
      PROJECT_REF: target, SUPABASE_URL: `https://${target}.supabase.co`,
      SUPABASE_SERVICE_KEY: 'local-mock-value', SIGNUP_TAG: marker,
    },
    encoding: 'utf8', timeout: 5000,
  });
  const calls = readFileSync(logPath, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  return { result, calls };
}
const ids = users.map(x => x.userId);
const reads = ids.map(id => ['GET', id]);

test('all exact identities are verified before any mocked delete', t => {
  const { result, calls } = run(t, []);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(calls, [...reads, ...ids.map(id => ['DELETE', id])]);
});
test('a mismatched fourth identity prevents every mocked delete', t => {
  const { result, calls } = run(t, [null, null, null, 'wrong']);
  assert.match(result.stderr, /ownership mismatch/);
  assert.deepEqual(calls, reads);
});
test('a verification timeout prevents every mocked delete', t => {
  const { result, calls } = run(t, [null, 'network']);
  assert.notEqual(result.status, 0);
  assert.deepEqual(calls, reads.slice(0, 2));
});
test('a missing fixture is not deleted and repeated deletion is tolerated', t => {
  const { result, calls } = run(t, [null, 404, null, null, 404]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(calls, [...reads, ...[ids[0], ids[2], ids[3]].map(id => ['DELETE', id])]);
});
test('an unrecognized target and a stale manifest never call the mocked API', t => {
  for (const attempt of [
    run(t, [], 'not-the-staging-project'),
    run(t, [], undefined, { ...manifest, email: manifest.email.replace('a2', 'a1') }),
  ]) {
    assert.notEqual(attempt.result.status, 0);
    assert.deepEqual(attempt.calls, []);
  }
});
