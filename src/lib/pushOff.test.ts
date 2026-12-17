import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const select = vi.fn();
vi.mock('./supabase', () => ({ supabase: () => ({ rpc, from: () => ({ select }) }) }));
const { TELL_MS, doneLeaving, dropPushHere, keepPushHere, stopPushEverywhere, stopPushHere } = await import('./pushOff');

const unsubscribe = vi.fn();
const subscription = (name: string) => ({ endpoint: `https://push.test/${name}`, unsubscribe, toJSON: () => ({ endpoint: `https://push.test/${name}`, keys: { p256dh: 'k', auth: 'a' } }) });
const here = (subscribed: boolean, name = 'phone') => Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {
  getRegistration: async () => ({ pushManager: { getSubscription: async () => (subscribed ? subscription(name) : null) } }),
} });
const device = (name: string) => ({ endpoint: `https://push.test/${name}`, p256dh: 'k', auth: 'a', user_agent: name });

beforeEach(() => { doneLeaving(); rpc.mockReset().mockResolvedValue({ error: null }); select.mockReset(); unsubscribe.mockReset().mockResolvedValue(true); here(true); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); Reflect.deleteProperty(navigator, 'serviceWorker'); });

describe('SESS-01b: signing out stops notifications', () => {
  it('on this device only: tells the server, then ends the subscription here', async () => {
    await stopPushHere();
    expect(rpc.mock.calls).toEqual([['remove_push_subscription', { p_endpoint: 'https://push.test/phone' }]]);
    await vi.waitFor(() => expect(unsubscribe).toHaveBeenCalledTimes(1));
  });

  it('with no connection: asks the server nothing, and still ends it here', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await stopPushHere();
    expect(rpc).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(unsubscribe).toHaveBeenCalledTimes(1));
  });

  it('never holds up the sign-out for long, or stops it', async () => {
    vi.useFakeTimers();
    rpc.mockReturnValueOnce(new Promise(() => undefined));
    const slow = stopPushHere();
    await vi.advanceTimersByTimeAsync(TELL_MS);
    await slow;
    vi.useRealTimers();
    rpc.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    unsubscribe.mockRejectedValue(new Error('push service'));
    await expect(stopPushHere()).resolves.toBeUndefined();
    await expect(dropPushHere()).resolves.toBeUndefined();
  });

  it('does nothing on a device with notifications off, or none at all', async () => {
    here(false);
    await stopPushHere();
    Reflect.deleteProperty(navigator, 'serviceWorker');
    await stopPushHere();
    await dropPushHere();
    expect(rpc).not.toHaveBeenCalled();
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it('everywhere: removes every device, and can put them back', async () => {
    select.mockResolvedValue({ data: [device('phone'), device('laptop')], error: null });
    const putBack = await stopPushEverywhere();
    expect(rpc.mock.calls.map(([name, args]) => [name, args.p_endpoint])).toEqual([
      ['remove_push_subscription', 'https://push.test/phone'], ['remove_push_subscription', 'https://push.test/laptop']]);
    rpc.mockClear();
    await putBack();
    expect(rpc.mock.calls).toEqual(['phone', 'laptop'].map((name) =>
      ['save_push_subscription', { p_endpoint: `https://push.test/${name}`, p_p256dh: 'k', p_auth: 'a', p_user_agent: name }]));
  });

  it('everywhere: when one device can\'t be removed, puts the others back and says so', async () => {
    select.mockResolvedValue({ data: [device('phone'), device('laptop')], error: null });
    rpc.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: new Error('busy') });
    await expect(stopPushEverywhere()).rejects.toThrow('busy');
    expect(rpc.mock.calls.filter(([name]) => name === 'save_push_subscription')).toHaveLength(2);
    select.mockResolvedValue({ data: null, error: new Error('offline') });
    await expect(stopPushEverywhere()).rejects.toThrow('offline');
  });

  it('never waits for the browser either', async () => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: () => new Promise(() => undefined) } });
    let left = false;
    void stopPushHere().then(() => { left = true; });
    await vi.advanceTimersByTimeAsync(TELL_MS);
    expect(left).toBe(true);
  });

  it('the connection drops halfway through signing out everywhere: every device is back once it opens again', async () => {
    const server = new Map(['phone', 'laptop'].map((name) => [`https://push.test/${name}`, name]));
    let up = true;
    rpc.mockImplementation(async (name: string, args: { p_endpoint: string }) => {
      if (!up) throw new TypeError('Failed to fetch');
      if (name === 'save_push_subscription') server.set(args.p_endpoint, 'back'); else server.delete(args.p_endpoint);
      return { error: null };
    });
    select.mockResolvedValue({ data: [device('phone'), device('laptop')], error: null });
    const putBack = await stopPushEverywhere();
    up = false;                     // signOut is called now, and fails
    await putBack();
    doneLeaving();
    expect(server.size, 'lost on the server, while both browsers still say "on"').toBe(0);
    await keepPushHere();           // still no connection: nothing breaks
    up = true;
    await keepPushHere();           // the phone, when it's back online
    here(true, 'laptop');
    await keepPushHere();           // the laptop, when WMT is next opened there
    expect([...server.keys()].sort()).toEqual(['https://push.test/laptop', 'https://push.test/phone']);
  });

  it('a save on its way when she signs out can\'t bring the device back', async () => {
    const order: string[] = [];
    let finish = () => undefined as void;
    rpc.mockImplementation((name: string) => {
      if (name === 'save_push_subscription') return new Promise((resolve) => { finish = () => { order.push('saved'); resolve({ error: null }); }; });
      order.push('removed');
      return Promise.resolve({ error: null });
    });
    void keepPushHere();
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    const leaving = stopPushHere();
    void keepPushHere();            // the connection blinks while she's signing out
    finish();
    await leaving;
    expect(order).toEqual(['saved', 'removed']);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('keeps nothing for a browser with notifications off', async () => {
    here(false);
    await keepPushHere();
    expect(rpc).not.toHaveBeenCalled();
  });
});
