// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { run, type Env } from './sender';

const ENV: Env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', SEND_ENABLED: 'true' };
afterEach(() => vi.unstubAllGlobals());

describe('the notification sender (D-08)', () => {
  it('sends nothing until sending is switched on', async () => {
    const push = vi.fn();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await run({ ...ENV, SEND_ENABLED: undefined }, push)).toMatchObject({ mode: 'dry-run', claimed: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it('pushes each claimed notification to every device and reports back, removing devices that are gone', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body: string }) => {
      calls.push({ url, body: JSON.parse(init.body) });
      if (url.endsWith('/claim_notifications')) {
        return new Response(JSON.stringify([
          { id: 'n1', user_id: 'u1', title: 'Last call', body: 'Lock in an hour', url: '/today', urgent: true,
            devices: [{ endpoint: 'https://push.example.test/phone', p256dh: 'k', auth: 'a' }, { endpoint: 'https://push.example.test/old', p256dh: 'k', auth: 'a' }] },
          { id: 'n2', user_id: 'u2', title: 'Your day', body: '3 actions', url: '/today', urgent: false,
            devices: [{ endpoint: 'https://push.example.test/broken', p256dh: 'k', auth: 'a' }] },
        ]));
      }
      return new Response(null, { status: 204 });
    }));
    const push = vi.fn(async (device: { endpoint: string }) => (device.endpoint.endsWith('/old') ? 410 : device.endpoint.endsWith('/broken') ? 500 : 201));
    const result = await run(ENV, push);
    expect(result).toEqual({ mode: 'sent', claimed: 2, sent: 1, failed: 1, gone: 1 });
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ endpoint: 'https://push.example.test/phone' }),
      JSON.stringify({ title: 'Last call', body: 'Lock in an hour', url: '/today', tag: 'n1' }), expect.anything(), true);
    const reports = calls.filter((c) => c.url.endsWith('/report_notification')).map((c) => c.body);
    expect(reports).toEqual([
      { p_id: 'n1', p_sent: true, p_error: null, p_gone_endpoints: ['https://push.example.test/old'] },
      { p_id: 'n2', p_sent: false, p_error: 'HTTP 500', p_gone_endpoints: [] },
    ]);
  });
});
