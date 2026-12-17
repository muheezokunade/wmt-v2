// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';
import { handleTestPush, type TestEnv } from './testPush';

const ENV: TestEnv = {
  SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv',
  SEND_ENABLED: 'true', ALLOWED_ORIGINS: 'https://app.example.test',
};
const SPACE = '00000000-0000-4000-8000-000000000001';
const USER = '00000000-0000-4000-8000-0000000000a1';
afterEach(() => vi.unstubAllGlobals());

function request(init: { method?: string; origin?: string | null; token?: string | null; space?: string } = {}) {
  const headers: Record<string, string> = {};
  if (init.origin !== null) headers.Origin = init.origin ?? 'https://app.example.test';
  if (init.token !== null) headers.Authorization = `Bearer ${init.token ?? 'member-token'}`;
  return new Request(`https://notify.example.test/v1/test?space=${init.space ?? SPACE}`, { method: init.method ?? 'POST', headers });
}

/** Supabase as the Worker sees it: Auth knows the member; start_test_push answers as given. */
function supabase(start: () => Response) {
  const calls: Array<{ url: string; body: unknown }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: USER });
    if (url.endsWith('/rpc/start_test_push')) return start();
    return new Response(null, { status: 204 });
  }));
  return calls;
}

describe('Send a test notification (D-08)', () => {
  it('answers the browser preflight from the app only', async () => {
    const ok = await handleTestPush(request({ method: 'OPTIONS' }), ENV, vi.fn());
    expect(ok.status).toBe(204);
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example.test');
    const other = await handleTestPush(request({ method: 'OPTIONS', origin: 'https://evil.example.test' }), ENV, vi.fn());
    expect(other.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('refuses another site, a missing token, a bad Space and a dry-run sender before sending anything', async () => {
    const calls = supabase(() => Response.json({}));
    const push = vi.fn();
    expect((await handleTestPush(request({ origin: 'https://evil.example.test' }), ENV, push)).status).toBe(403);
    expect((await handleTestPush(request({ token: null }), ENV, push)).status).toBe(401);
    expect((await handleTestPush(request({ space: 'not-a-space' }), ENV, push)).status).toBe(400);
    const off = await handleTestPush(request(), { ...ENV, SEND_ENABLED: 'false' }, push);
    expect(off.status).toBe(503);
    expect(await off.json()).toEqual({ error: 'sending_off' });
    expect(push).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('pushes the lock reminder to each of the member\'s devices once, now, and reports back', async () => {
    const calls = supabase(() => Response.json({
      id: 'n-test', title: 'One hour to the lock', body: 'A test from Settings.', url: '/today',
      devices: [{ endpoint: 'https://push.example.test/android', p256dh: 'k', auth: 'a' },
                { endpoint: 'https://push.example.test/iphone', p256dh: 'k', auth: 'a' },
                { endpoint: 'https://push.example.test/old', p256dh: 'k', auth: 'a' }],
    }));
    const push = vi.fn(async (device: { endpoint: string }) => (device.endpoint.endsWith('/old') ? 410 : 201));
    const reply = await handleTestPush(request(), ENV, push);
    expect(reply.status).toBe(200);
    expect(await reply.json()).toEqual({ sent: 2, devices: 3 });
    expect(push).toHaveBeenCalledTimes(3);
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ endpoint: 'https://push.example.test/android' }),
      JSON.stringify({ title: 'One hour to the lock', body: 'A test from Settings.', url: '/today', tag: 'n-test' }),
      { publicKey: 'pub', privateKey: 'priv', subject: 'https://wemovetomorrow.com' }, true);
    // The member is the one Auth checked, never one the browser names.
    expect(calls.find((c) => c.url.endsWith('/rpc/start_test_push'))?.body).toEqual({ p_user: USER, p_space: SPACE });
    expect(calls.find((c) => c.url.endsWith('/rpc/report_notification'))?.body).toEqual(
      { p_id: 'n-test', p_sent: true, p_error: null, p_gone_endpoints: ['https://push.example.test/old'] });
  });

  it('says so when no device has notifications on', async () => {
    supabase(() => Response.json({ id: null, devices: [] }));
    const push = vi.fn();
    const reply = await handleTestPush(request(), ENV, push);
    expect(reply.status).toBe(409);
    expect(await reply.json()).toEqual({ error: 'no_device' });
    expect(push).not.toHaveBeenCalled();
  });

  it('passes on the hourly limit as 429', async () => {
    supabase(() => new Response(JSON.stringify({ code: 'PT429', message: 'slow_down' }), { status: 429 }));
    const reply = await handleTestPush(request(), ENV, vi.fn());
    expect(reply.status).toBe(429);
    expect(await reply.json()).toEqual({ error: 'slow_down' });
  });

  it('is reached at POST /v1/test on the Worker', async () => {
    supabase(() => Response.json({ id: null, devices: [] }));
    const reply = await worker.fetch(request(), ENV);
    expect(reply.status).toBe(409);
  });
});
