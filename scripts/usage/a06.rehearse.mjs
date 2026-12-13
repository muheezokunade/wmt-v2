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
