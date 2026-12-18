// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REQUEST_BUDGET, run, type Env } from './sender';
import { EMAIL_REQUESTS } from './email';

const ENV: Env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', SEND_ENABLED: 'true' };
afterEach(() => vi.unstubAllGlobals());

const device = (i: number) => ({ endpoint: `https://push.example.test/device-${i}`, p256dh: 'fake', auth: 'fake' });
const fixture = (count: number, devices = 1) => Array.from({ length: count }, (_, i) => ({
  id: `synthetic-${i}`, user_id: 'synthetic', title: 'Fixture', body: 'Never sent', url: '/today', urgent: false,
  devices: Array.from({ length: devices }, (_, d) => device(d)),
}));

/** A fake database that claims what fits the requested budget and counts every outside request. */
function fakeDatabase(queued: ReturnType<typeof fixture>, options: { reportStatus?: number } = {}) {
  const state = { calls: 0, claimArgs: [] as unknown[], reports: [] as unknown[] };
  const charge = () => {
    state.calls += 1;
    if (state.calls > REQUEST_BUDGET) throw new Error('fixture request budget exceeded');
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body: string }) => {
    charge();
    const body = JSON.parse(init.body);
    if (url.endsWith('/claim_notification_batch')) {
      state.claimArgs.push(body);
      const batch: typeof queued = [];
      let cost = 2;
      for (let next = queued[0]; next && cost + next.devices.length <= body.p_budget; next = queued[0]) {
        cost += next.devices.length;
        batch.push(next);
        queued.shift();
      }
      return Response.json(batch);
    }
    if (url.endsWith('/report_notifications')) {
      state.reports.push(body);
      return options.reportStatus ? new Response(null, { status: options.reportStatus }) : Response.json(body.p_reports.length);
    }
    throw new Error(`unexpected request to ${url}`);
  }));
  return { state, push: vi.fn(async () => { charge(); return 201; }) };
}

describe('the notification sender (D-08)', () => {
  it('sends nothing until sending is switched on', async () => {
    const push = vi.fn();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await run({ ...ENV, SEND_ENABLED: undefined }, push)).toMatchObject({ mode: 'dry-run', claimed: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it('pushes each claimed notification to every device and reports the batch once, removing devices that are gone', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body: string }) => {
      calls.push({ url, body: JSON.parse(init.body) });
      if (url.endsWith('/claim_notification_batch')) {
        return Response.json([
          { id: 'n1', user_id: 'u1', title: 'Last call', body: 'Lock in an hour', url: '/today', urgent: true,
            devices: [{ endpoint: 'https://push.example.test/phone', p256dh: 'k', auth: 'a' }, { endpoint: 'https://push.example.test/old', p256dh: 'k', auth: 'a' }] },
          { id: 'n2', user_id: 'u2', title: 'Your day', body: '3 actions', url: '/today', urgent: false,
            devices: [{ endpoint: 'https://push.example.test/broken', p256dh: 'k', auth: 'a' }] },
        ]);
      }
      return Response.json(2);
    }));
    const push = vi.fn(async (d: { endpoint: string }) => (d.endpoint.endsWith('/old') ? 410 : d.endpoint.endsWith('/broken') ? 500 : 201));
    const result = await run(ENV, push);
    expect(result).toEqual({ mode: 'sent', claimed: 2, sent: 1, failed: 1, gone: 1, requests: 5, full: false });
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ endpoint: 'https://push.example.test/phone' }),
      JSON.stringify({ title: 'Last call', body: 'Lock in an hour', url: '/today', tag: 'n1' }), expect.anything(), true);
    expect(calls.map((c) => c.url.split('/').pop())).toEqual(['claim_notification_batch', 'report_notifications']);
    expect(calls[1]?.body).toEqual({ p_reports: [
      { id: 'n1', sent: true, error: null, gone: ['https://push.example.test/old'] },
      { id: 'n2', sent: false, error: 'HTTP 500', gone: [] },
    ] });
  });

  it('F-02: one run sends 48 single-device reminders within the 50-request limit', async () => {
    const { state, push } = fakeDatabase(fixture(100));
    const result = await run(ENV, push);
    expect(state.claimArgs).toEqual([{ p_budget: 50 }]);
    expect(result).toMatchObject({ claimed: 48, sent: 48, failed: 0, requests: 50 });
    expect(state.calls).toBe(50);
    expect(push).toHaveBeenCalledTimes(48);
  });

  it('F-02: 1,000 single-device reminders go out in 21 runs, about 21 minutes at one run a minute', async () => {
    const queued = fixture(1000);
    let runs = 0;
    let sent = 0;
    while (queued.length) {
      const { state, push } = fakeDatabase(queued);
      sent += (await run(ENV, push)).sent;
      expect(state.calls).toBeLessThanOrEqual(REQUEST_BUDGET);
      runs += 1;
    }
    expect(sent).toBe(1000);
    expect(runs).toBe(21);
  });

  it('F-02: members with four devices still fit the limit (12 reminders, 50 requests)', async () => {
    const { state, push } = fakeDatabase(fixture(15, 4));
    const result = await run(ENV, push);
    expect(result).toMatchObject({ claimed: 12, sent: 12, requests: 50 });
    expect(state.calls).toBe(50);
    expect(push).toHaveBeenCalledTimes(48);
  });

  it('F-02: with email on, the push run leaves room for the email run', async () => {
    const { state, push } = fakeDatabase(fixture(100));
    const result = await run(ENV, push, REQUEST_BUDGET - EMAIL_REQUESTS);
    expect(EMAIL_REQUESTS).toBe(21);
    expect(state.claimArgs).toEqual([{ p_budget: 29 }]);
    expect(result).toMatchObject({ claimed: 27, requests: 29 });
  });

  it('F-02: never goes over its budget even if the database returns too much', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls += 1;
      return url.endsWith('/claim_notification_batch') ? Response.json(fixture(60)) : Response.json(0);
    }));
    const push = vi.fn(async () => { calls += 1; return 201; });
    const result = await run(ENV, push);
    expect(calls).toBe(50);
    expect(result).toMatchObject({ claimed: 60, sent: 48, requests: 50 });
  });

  it('F-02: a failed batch report throws, leaving the claims to be reclaimed after the lease', async () => {
    const { state, push } = fakeDatabase(fixture(3), { reportStatus: 503 });
    await expect(run(ENV, push)).rejects.toThrow('Notification delivery report failed');
    expect(push).toHaveBeenCalledTimes(3);
    expect(state.reports).toHaveLength(1);
  });
});
