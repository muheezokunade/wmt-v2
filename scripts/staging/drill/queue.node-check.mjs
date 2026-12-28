import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drain } from './queue.mjs';

const settings = {
  sender: 'https://wmt-notify-staging.example.workers.dev',
  sink: 'https://wmt-push-sink-staging.example.workers.dev',
  tag: '123', total: 80, service: 'fixture',
};
const skip = () => {};
for (const total of [80, 1000]) {
  test('isolated runner queue delivers ' + total + ' in disjoint slices', async () => {
    let delivered = 0;
    const lines = [];
    await drain({ ...settings, total }, async (url, options) => {
      assert.equal(options.redirect, 'error');
      if (url === settings.sink + '/v1/health') return Response.json({ ok: true });
      assert.equal(url, settings.sender + '/v1/drill/123/' + delivered);
      if (!options.method) return new Response(null, {status:405});
      const {tag, sink, p256dh, auth} = JSON.parse(options.body);
      assert.equal(tag, settings.tag);
      assert.equal(sink, settings.sink);
      assert.equal(p256dh.length, 87);
      assert.equal(auth.length, 22);
      const offset = delivered;
      const sent = Math.min(9, total - offset);
      delivered += sent;
      return Response.json({ tag, sent, offset, first: offset + 1, last: delivered });
    }, skip, line => lines.push(line));
    assert.equal(delivered, total);
    assert.equal(lines.length, Math.ceil(total / 9) + 1);
  });
}
test('no retries or queue advancement after an ambiguous receipt', async () => {
  let calls = 0;
  await assert.rejects(drain(settings, async (url, options) => {
    if (url.endsWith('/health')) return Response.json({ok:true});
    if (!options.method) return new Response(null, {status:405});
    calls++;
    return Response.json({ tag:'456', sent:9, offset:0, first:1, last:2 });
  }, skip, skip), /Invalid receipt/);
  assert.equal(calls, 1);
});
test('reject a different account or a lookalike origin before network access', async () => {
  for (const suffix of ['.invalid', '/other']) {
    await assert.rejects(drain({ ...settings, sink:settings.sink+suffix }, assert.fail), /Invalid staging/);
  }
});

test('AUD-03 keeps only fixed failure categories without replay or raw diagnostics', async () => {
  for (const error of ['synthetic delivery failed', 'synthetic hop failed', 'wrong synthetic receipt', 'private detail']) {
    let attempts = 0;
    await assert.rejects(drain(settings, async (url, options) => {
      if (url.endsWith('/health')) return Response.json({ok:true});
      if (!options.method) return new Response(null, {status:405});
      attempts++;
      return Response.json({ error, detail:'private detail' }, {status:502});
    }, skip, skip), { message: 'Staging drill HTTP 502: ' + (error === 'private detail' ? 'unknown' : error) });
    assert.equal(attempts, 1);
  }
});

test('SALAH-QUEUE: 150 go to the queue in one call, with synthetic keys, and the queued time comes back', async () => {
  const lines = [];
  let posted = 0;
  const at = await drain({ ...settings, total: 150 }, async (url, options) => {
    if (url === settings.sink + '/v1/health') return Response.json({ ok: true });
    assert.equal(url, settings.sender + '/v1/drill-queue/123');
    posted += 1;
    const { tag, sink, total, p256dh, auth } = JSON.parse(options.body);
    assert.deepEqual([tag, sink, total, p256dh.length, auth.length], ['123', settings.sink, 150, 87, 22]);
    return Response.json({ tag, queued: 50, at: 1234 });
  }, async () => {}, line => lines.push(line));
  assert.equal(posted, 1);
  assert.equal(at, 1234);
  assert.match(lines[0], /150 synthetic devices queued as 50 runs/);
});
