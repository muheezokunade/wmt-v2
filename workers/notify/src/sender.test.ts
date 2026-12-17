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
  it('A-03: bounds real sender fan-out below the simulated 50 calls', async () => {
    let calls = 0;
    const charge = () => {
      calls++;
      if (calls > 50) throw new Error('fixture request budget exceeded');
    };
    const devices = Array.from({length:4}, (_,i) =>
      ({endpoint:`https://push.example.test/device-${i}`, p256dh:'fake', auth:'fake'}));
    const queued = Array.from({length:15}, (_,i) =>
      ({id:`n-${i}`, user_id:'synthetic', title:'Fixture', body:'Never sent', url:'/today', urgent:true, devices}));
    let requested: unknown;
    const fetchMock = vi.fn(async (url: string, init: {body:string}) => {
      charge();
      if (url.endsWith('/claim_notifications')) requested = JSON.parse(init.body);
      return url.endsWith('/claim_notifications') ? Response.json(queued) : new Response(null,{status:204});
    });
    vi.stubGlobal('fetch', fetchMock);
    const push = vi.fn(async () => { charge(); return 201; });
    const result = await run(ENV, push);
    expect(requested).toEqual({p_limit:15});
    expect(result).toMatchObject({claimed:15,sent:9,failed:0});
    expect(calls).toBe(46);
    expect(push).toHaveBeenCalledTimes(36);
  });

  it('A-03: continues with the next claim when the first report fails', async () => {
    const queued = ['synthetic-1','synthetic-2'].map(id => ({
      id, user_id:'synthetic', title:'Fixture', body:'Never sent', url:'/today', urgent:true,
      devices:[{endpoint:'https://push.example.test/one',p256dh:'fake',auth:'fake'}],
    }));
    let reports = 0;
    vi.stubGlobal('fetch',vi.fn(async (url: string) => {
      if (url.endsWith('/claim_notifications')) return Response.json(queued);
      return new Response(null,{status:++reports===1?503:204});
    }));
    const push = vi.fn(async()=>201);
    await expect(run(ENV,push)).rejects.toThrow('Notification delivery report failed');
    expect(reports).toBe(2);
    expect(push).toHaveBeenCalledTimes(2);
  });

});
