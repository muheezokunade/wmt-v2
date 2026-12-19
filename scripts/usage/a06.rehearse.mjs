import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMetrics, evaluate, stagingBase } from './a06.mjs';

const snapshot = { bytes: 349999999, tx: 100, boot: 1, at: 1000 };
const day = 86400000;
test('A-06 only accepts the staging ref', () => {
  for (const ref of ['', undefined, 'not-staging', 'other/../']) assert.throws(() => stagingBase(ref));
});
test('A-06 reads external network bytes, excluding loopback and unrelated metrics', () => {
  assert.deepEqual(parseMetrics(`# TYPE node_network_transmit_bytes_total counter
node_boot_time_seconds 1.0e+3
node_network_transmit_bytes_total{device="lo"} 999
node_network_transmit_bytes_total{device="eth0",id="a"} 1.5e+6
node_network_receive_bytes_total{device="eth0"} 888`), { tx: 1500000, boot: 1000 });
  assert.throws(() => parseMetrics('node_network_transmit_bytes_total{device="lo"} 10'));
});
test('A-06 alerts at exactly 70% and projects over the actual sample interval', () => {
  assert.deepEqual(evaluate(snapshot).alerts, []);
  const result = evaluate({ ...snapshot, bytes: 350000000, at: 1000 + day * 1.5, tx: 175000100 }, snapshot);
  assert.equal(result.month, 3500000000);
  assert.equal(result.alerts.length, 2);
});
test('A-06 missing, stale, reset and malformed samples cannot masquerade as low usage', () => {
  const now = { ...snapshot, at: day + 1000 };
  for (const old of [undefined, { ...snapshot, boot: 2 }, { ...snapshot, tx: 200 },
    { ...snapshot, at: now.at }, { ...snapshot, at: -3 * day }]) {
    assert.equal(evaluate(now, old).month, null);
  }
  for (const bytes of [-1, NaN, null, undefined]) assert.throws(() => evaluate({ ...now, bytes }));
});

import { readFileSync } from 'node:fs';
const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
test('production uses a main-only job, isolated baselines and no application queries', () => {
  const workflow = read('../../.github/workflows/a06-usage.yml');
  assert.match(workflow, /if: github.ref == 'refs\/heads\/main' && github.event_name != 'pull_request'/);
  assert.match(workflow, /target: \[staging, production\]/);
  assert.match(workflow, /restore-keys: a06-\$\{\{ matrix.target \}\}-v1-/);
  // CI-PRIVATE: in private mode there are no environments; the job then starts with the production guard.
  assert.match(workflow, /environment: \$\{\{ (matrix.target|vars\.CI_MODE != 'private' && \(matrix\.target\) \|\| '') \}\}/);
  if (workflow.includes('CI_MODE')) assert.match(workflow, /Private mode: production only from main, started by muheezokunade/);
  const sql = read('production.sql').replace(/\s+/g, ' ').trim();
  assert.equal(sql, "begin read only; set local statement_timeout = '10s'; select json_build_object('bytes', pg_database_size(current_database())); commit;");
});

test('production requires its own project and explicit plan confirmation for Pro limits', async () => {
  const { sampleConfig } = await import('./a06.mjs');
  const ref = read('../../.github/workflows/go-live.yml').match(/PRODUCTION_REF: ([a-z]+)/)[1];
  assert.throws(() => sampleConfig('staging', ref));
  assert.throws(() => sampleConfig('production', 'ymyijyrbcnudogecvacd'));
  assert.throws(() => sampleConfig('production', ''));
  assert.throws(() => sampleConfig('unknown', ref));
  assert.throws(() => sampleConfig('production', ref, 'typo'));
  assert.equal(sampleConfig('production', ref).plan, 'Free');
  const plan = sampleConfig('production', ref, 'pro').plan;
  assert.equal(plan, 'Pro');
  const now = { ...snapshot, at: 1000 + day, bytes: 5600000000, tx: 5833333434 };
  assert.equal(evaluate(now, snapshot, plan).alerts.length, 2);
  assert.equal(evaluate({ ...now, bytes: now.bytes - 1, tx: now.tx - 1 }, snapshot, plan).alerts.length, 0);
});

test('production report needs only aggregate bytes and never reads staging retention counts', async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const cwd = mkdtempSync(join(tmpdir(), 'a06-test-'));
  try {
    const ref = read('../../.github/workflows/go-live.yml').match(/PRODUCTION_REF: ([a-z]+)/)[1];
    writeFileSync(join(cwd, 'mock.mjs'), `
      globalThis.fetch = async (url, options) => {
        if (url !== 'https://api.supabase.com/v1/projects/' + process.env.PROJECT_REF + '/analytics/endpoints/metrics'
            || (options.method ?? 'GET') !== 'GET') throw new Error('Unexpected metrics call');
        return new Response('node_network_transmit_bytes_total{device="eth0"} 12345');
      };`);
    for (const bytes of [349999999, 350000000]) {
      writeFileSync(join(cwd, 'usage-db.json'), JSON.stringify({ bytes }));
      const result = spawnSync(process.execPath, ['--import', './mock.mjs', fileURLToPath(new URL('a06.mjs', import.meta.url))],
        { cwd, encoding: 'utf8', env: { PROJECT_REF: ref, SAMPLE_TARGET: 'production', SUPABASE_ACCESS_TOKEN: 'offline-only' } });
      assert.equal(result.status, bytes === 350000000 ? 1 : 0, result.stderr);
      assert.match(result.stdout, /production Free/);
      assert.match(result.stdout, /transmit counter 12345/);
      assert.doesNotMatch(result.stdout, /Retention|offline-only/);
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
