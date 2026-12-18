// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { drainToken, handleDrain, type DrainEnv } from './extraRuns';
import type { Push } from './sender';

const sink = 'https://wmt-push-sink-staging.fixture.workers.dev';
const tag = '12345';
const batch = { tag, sink, total: 80, auth: 'A'.repeat(22), p256dh: 'B'.repeat(87) };

async function fixture() {
  const env: DrainEnv = {
    SENTRY_ENVIRONMENT: 'staging', DRILL_SINK_ORIGIN: sink, SUPABASE_URL: 'https://unreachable.invalid',
    SUPABASE_SERVICE_KEY: 'fixture', SEND_ENABLED: 'true', VAPID_PUBLIC_KEY: 'test', VAPID_PRIVATE_KEY: 'test',
    DRILL_SINK: { fetch: async () => new Response(null, { status: 201 }) },
    NOTIFY_SELF: { fetch: req => handleDrain(req, env, push) },
  };
  const push = vi.fn<Push>(async () => 201);
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('No shared queue access'); }));
  const headers = { 'x-notify-drain': await drainToken('fixture'), 'x-notify-hop': '1' };
  const call = (body = batch, path = '/v1/drill/12345/0') =>
    handleDrain(new Request('https://example.test' + path, { method: 'POST', headers, body: JSON.stringify(body) }), env, push);
  return { call, push, env };
}
afterEach(() => vi.unstubAllGlobals());

it('rejects untagged staging claims before touching the shared queue', async () => {
  const { call } = await fixture();
  await call(batch, '/v1/drain');
  expect(fetch).not.toHaveBeenCalled();
});

it('keeps synthetic device destinations and reports bound to the run across all three hops', async () => {
  const { call, push } = await fixture();
  const response = await call();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ tag, offset: 0, sent: 9 });
  expect(push.mock.calls.map(([d]) => d.endpoint)).toEqual(Array.from({length:9},(_,i)=>sink+'/drill/'+tag+'/'+i));
  expect(fetch).not.toHaveBeenCalled();
});

it('rejects wrong tags, fake sink lookalikes, wrong hops and non-staging environments', async () => {
  const { call, env, push } = await fixture();
  expect((await call({ ...batch, tag: '54321' })).status).toBe(400);
  expect((await call({ ...batch, sink: sink + '.invalid' })).status).toBe(400);
  expect((await call(batch, '/v1/drill/12345/4')).status).toBe(400);
  env.SENTRY_ENVIRONMENT = 'production';
  expect((await call()).status).toBe(403);
  expect(fetch).not.toHaveBeenCalled();
  expect(push).not.toHaveBeenCalled();
});

it.each([80, 1000])('drains %i synthetic reminders exactly once, including a partial last tick', async total => {
  const { call, push } = await fixture();
  for (let offset = 0; offset < total; offset += 9) {
    const res = await call({ ...batch, total }, '/v1/drill/12345/' + offset);
    expect(await res.json()).toMatchObject({ tag, offset, sent: Math.min(9, total - offset) });
  }
  expect(push).toHaveBeenCalledTimes(total);
  expect(new Set(push.mock.calls.map(([d]) => d.endpoint)).size).toBe(total);
  expect(fetch).not.toHaveBeenCalled();
});

it('AUD-03 uses only the staging service binding for encrypted synthetic POSTs', async () => {
  const { env } = await fixture();
  const { default: worker } = await import('./index');
  const { b64urlEncode } = await import('./webpush');
  const key = async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    return { pub: b64urlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
      priv: (await crypto.subtle.exportKey('jwk', pair.privateKey)).d! };
  };
  const vapid = await key();
  env.VAPID_PUBLIC_KEY = vapid.pub;
  env.VAPID_PRIVATE_KEY = vapid.priv;
  const requests: Request[] = [];
  const bound = { ...env, DRILL_SINK: { async fetch(req: Request) {
    requests.push(req);
    return new Response(null, { status: 201 });
  } } };
  const request = new Request('https://example.test/v1/drill/12345/72', {
    method: 'POST', headers: { 'x-notify-drain': await drainToken('fixture'), 'x-notify-hop': '1' },
    body: JSON.stringify({ ...batch, p256dh: (await key()).pub }),
  });
  bound.NOTIFY_SELF = { fetch: req => worker.fetch(req, bound) };
  const result = await worker.fetch(request.clone(), bound);
  expect(result.status).toBe(200);
  expect(requests).toHaveLength(8);
  for (const [i, req] of requests.entries()) {
    expect(req.url).toBe(sink + '/drill/12345/' + (72 + i));
    expect(req.method).toBe('POST');
    expect(req.headers.get('Content-Encoding')).toBe('aes128gcm');
    expect(req.headers.get('Authorization')).toMatch(/^vapid /);
    expect((await req.arrayBuffer()).byteLength).toBeGreaterThan(100);
  }
  env.DRILL_SINK = undefined;
  expect((await worker.fetch(request, env)).status).toBe(503);
  expect(fetch).not.toHaveBeenCalled();
});
