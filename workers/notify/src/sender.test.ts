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
      calls.push({ url, body: init?.body ? JSON.parse(init.body) : null });
      if (url.includes('/rest/v1/notifications?')) {
        return new Response('[]', { headers: { 'Content-Range': '*/0' } });
      }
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
    expect(result).toMatchObject({ mode: 'sent', claimed: 2, sent: 1, failed: 1, gone: 1, queueDepth: 0, oldestDueAgeSeconds: 0, reportFailures: 0, stopped: 'drained' });
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ endpoint: 'https://push.example.test/phone' }),
      JSON.stringify({ title: 'Last call', body: 'Lock in an hour', url: '/today', tag: 'n1' }), expect.anything(), true);
    const reports = calls.filter((c) => c.url.endsWith('/report_notification')).map((c) => c.body);
    expect(reports).toEqual(expect.arrayContaining([
      { p_id: 'n1', p_sent: true, p_error: null, p_gone_endpoints: ['https://push.example.test/old'] },
      { p_id: 'n2', p_sent: false, p_error: 'HTTP 500', p_gone_endpoints: [] },
    ]));
    expect(reports).toHaveLength(2);
  });
});

describe('F-02: reminder sender capacity', () => {
  it('F-02: drains 1,000 urgent due reminders in one invocation without claiming or reporting an ID twice', async () => {
    const backlog = Array.from({ length: 1000 }, (_, i) => ({
      id: 'n' + i, user_id: 'u' + i, title: 'Lock warning', body: 'Your day closes soon',
      url: '/today', urgent: true,
      devices: [{ endpoint: 'https://push.example.test/' + i, p256dh: 'k', auth: 'a' }],
    }));
    const remaining = [...backlog];
    const reports: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
      if (url.endsWith('/claim_notifications')) {
        const { p_limit } = JSON.parse(init?.body ?? '{}');
        return new Response(JSON.stringify(remaining.splice(0, Math.min(p_limit, 500))));
      }
      if (url.endsWith('/report_notification')) {
        const { p_id } = JSON.parse(init?.body ?? '{}');
        reports.push(p_id);
        return new Response(null, { status: 204 });
      }
      // The synthetic queue metrics query has no side effects.
      if (url.includes('/rest/v1/notifications?')) {
        return new Response(JSON.stringify(remaining.length ? [{ send_after: '2026-12-12T20:00:00Z' }] : []), {
          headers: { 'Content-Range': remaining.length ? '0-0/' + remaining.length : '*/0' },
        });
      }
      throw new Error('Unexpected request in synthetic sender regression: ' + url);
    }));
    const push = vi.fn(async () => 201);
    const result = await run(ENV, push);
    expect(result.claimed).toBe(1000);
    expect(result.sent).toBe(1000);
    expect(result.failed).toBe(0);
    expect(result).toMatchObject({ queueDepth: 0, oldestDueAgeSeconds: 0, stopped: 'drained', reportFailures: 0 });
    expect(remaining).toHaveLength(0);
    expect(push).toHaveBeenCalledTimes(1000);
    expect(reports).toHaveLength(1000);
    expect(new Set(reports).size).toBe(1000);
  });
});
