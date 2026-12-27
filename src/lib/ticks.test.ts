import { beforeEach, describe, expect, it, vi } from 'vitest';
import { anyWaiting, flushTicks, pendingFor, queueTick, AT_ONCE, TICK_LIMIT_MS, waitingBefore, waitingToSend } from './ticks';

const rpc = vi.fn();
vi.mock('./supabase', () => ({ supabase: () => ({ rpc }) }));

beforeEach(() => {
  window.localStorage.clear();
  rpc.mockReset();
});

describe('the tick queue (D-02)', () => {
  it('sends ticks oldest first, drops what the database refuses, and keeps the rest when offline', async () => {
    rpc
      .mockResolvedValueOnce({ error: null })
      .mockResolvedValueOnce({ error: { message: 'day_locked' } })
      .mockResolvedValueOnce({ error: { message: 'TypeError: Failed to fetch' } });
    queueTick({ userId: 'u', taskId: 'c', day: '2027-03-10', done: true }, new Date('2027-03-10T08:02:00Z'));
    queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: true }, new Date('2027-03-10T08:00:00Z'));
    queueTick({ userId: 'u', taskId: 'b', day: '2027-03-09', done: true }, new Date('2027-03-10T08:01:00Z'));

    const result = await flushTicks('u', Date.parse('2027-03-10T09:00:00Z'));
    expect(result).toMatchObject({ sent: 1, offline: true });
    expect(result.refused.map((r) => r.reason)).toEqual(['day_locked']);
    expect(rpc).toHaveBeenNthCalledWith(1, 'set_task_done', {
      p_task: 'a', p_day: '2027-03-10', p_done: true, p_mutation: expect.any(String), p_ticked_at: '2027-03-10T08:00:00.000Z', p_phone_now: expect.any(String), // SYNC-LATER part B: the phone's clock
    });
    expect(pendingFor('u', '2027-03-10')).toEqual(new Map([['c', true]]));
  });

  it('a retry sends the same mutation id, so the database never counts it twice', async () => {
    rpc.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } }).mockResolvedValueOnce({ error: null });
    queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: true });
    await flushTicks('u');
    await flushTicks('u');
    expect(rpc.mock.calls[0]?.[1].p_mutation).toBe(rpc.mock.calls[1]?.[1].p_mutation);
    expect(pendingFor('u', '2027-03-10').size).toBe(0);
  });

  it('the newest tap wins, and ticks older than 14 days are dropped', async () => {
    queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: true }, new Date('2027-03-10T08:00:00Z'));
    queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: false }, new Date('2027-03-10T08:05:00Z'));
    expect(pendingFor('u', '2027-03-10').get('a')).toBe(false);
    const result = await flushTicks('u', Date.parse('2027-03-30T00:00:00Z'));
    expect(rpc).not.toHaveBeenCalled();
    expect(result.refused).toHaveLength(2);
  });

  // G-03 rapid taps (A-01, #27 15 Dec): every tap starts a send. A send that started before the next
  // tap wrote its old copy of the queue back when it finished, which dropped the newer tap: offline it
  // was lost, and online the screen fell back to the server's old copy, so the action flicked back.
  it('G-03 rapid taps: a send that started earlier never drops a newer tap that is still waiting', async () => {
    let release = () => {};
    let held = false;
    rpc.mockImplementation((_fn: string, args: { p_done: boolean }) => {
      if (!args.p_done) return Promise.resolve({ error: { message: 'TypeError: Failed to fetch' } }); // the untick: offline
      if (!held) {
        held = true;
        return new Promise((resolve) => { release = () => resolve({ error: null }); }); // the tick: slow
      }
      return Promise.resolve({ error: null });
    });
    const at = Date.now();
    queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: true }, new Date(at));
    const first = flushTicks('u');
    queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: false }, new Date(at + 1000));
    const second = flushTicks('u');
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    await Promise.all([first, second]);
    expect(pendingFor('u', '2027-03-10').get('a'), 'the untick still waits for the connection').toBe(false);
  });

  it('G-03 rapid taps: tells the screen about each tick the server took, before it leaves the queue', async () => {
    rpc.mockResolvedValue({ error: null });
    queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: true });
    const seen: Array<[string, boolean, number]> = [];
    await flushTicks('u', Date.now(), (tick) => {
      seen.push([tick.taskId, tick.done, pendingFor('u', '2027-03-10').size]);
    });
    expect(seen).toEqual([['a', true, 1]]);
    expect(pendingFor('u', '2027-03-10').size).toBe(0);
  });

  // OFFLINE-REFUSED: ticking is paused while something is overdue. A tick made offline that arrives then used to be dropped.
  const paused = { error: { message: 'ticking_blocked' } };
  it('OFFLINE-REFUSED: a tick refused while ticking is paused waits, isn\'t shown as done, and is said once', async () => {
    rpc.mockResolvedValue(paused);
    const { tick } = queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: true, spaceId: 's' });
    expect((await flushTicks('u')).refused.map((r) => r.reason)).toEqual(['ticking_blocked']);
    expect(anyWaiting('u'), 'still on the phone').toBe(true);
    expect(pendingFor('u', '2027-03-10').size, 'not shown as done').toBe(0);
    expect(await flushTicks('u')).toEqual({ sent: 0, refused: [], offline: false });
    rpc.mockResolvedValue({ error: null });
    expect((await flushTicks('u')).sent, 'ticking has opened again').toBe(1);
    expect(rpc.mock.calls.map((c) => c[1].p_mutation)).toEqual([tick.id, tick.id, tick.id]);
    expect(rpc.mock.lastCall?.[1].p_ticked_at, 'the time it was made').toBe(tick.tickedAt);
    expect(anyWaiting('u')).toBe(false);
  });

  it('OFFLINE-REFUSED: if the day has locked by the time ticking opens, it\'s dropped and the member is told', async () => {
    rpc.mockResolvedValueOnce(paused).mockResolvedValueOnce({ error: { message: 'day_locked' } });
    queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: true, spaceId: 's' });
    await flushTicks('u');
    expect((await flushTicks('u')).refused.map((r) => r.reason)).toEqual(['day_locked']);
    expect(anyWaiting('u')).toBe(false);
  });

  it('OFFLINE-REFUSED: one held tick asks for all of its group, and another group\'s aren\'t kept back', async () => {
    rpc.mockResolvedValue(paused);
    const at = Date.now();
    ['a', 'b', 'c'].forEach((taskId, i) => queueTick({ userId: 'u', taskId, day: '2027-03-10', done: true, spaceId: 's' }, new Date(at + i)));
    queueTick({ userId: 'u', taskId: 'z', day: '2027-03-10', done: true, spaceId: 'other' }, new Date(at + 9));
    await flushTicks('u');
    rpc.mockClear();
    rpc.mockImplementation((_fn: string, args: { p_task: string }) => Promise.resolve(args.p_task === 'z' ? { error: null } : paused));
    expect((await flushTicks('u')).sent).toBe(1);
    expect(rpc.mock.calls.map((c) => c[1].p_task)).toEqual(['a', 'z']);
  });

  it('OFFLINE-REFUSED: a phone with no room holds it in memory', async () => {
    rpc.mockResolvedValue(paused);
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: true, spaceId: 's' });
    await flushTicks('u');
    expect(pendingFor('u', '2027-03-10').size).toBe(0);
    rpc.mockResolvedValue({ error: null });
    expect((await flushTicks('u')).sent).toBe(1);
    full.mockRestore();
  });
});

describe('TICK-WAITING: ticks go together on a slow line', () => {
  const day = '2027-03-10';
  const slow = (ms: number, answer: (task: string, done: boolean) => { error: { message: string } | null } = () => ({ error: null })) =>
    rpc.mockImplementation((_fn: string, args: { p_task: string; p_done: boolean }) => new Promise((give) => setTimeout(() => give(answer(args.p_task, args.p_done)), ms)));

  it('ten ticks for ten actions, 4 seconds an answer: all in by 12 seconds, not 40', async () => {
    vi.useFakeTimers();
    try {
      slow(4000);
      const at = Date.now();
      for (let i = 0; i < 10; i += 1) queueTick({ userId: 'u', taskId: `t${i}`, day, done: true }, new Date(at + i));
      let result: Awaited<ReturnType<typeof flushTicks>> | undefined;
      void flushTicks('u').then((r) => { result = r; });
      await vi.advanceTimersByTimeAsync(12_000);
      expect(result?.sent).toBe(10);
      expect(anyWaiting('u')).toBe(false);
      // Never more than a few at once.
      expect(rpc).toHaveBeenCalledTimes(10);
    } finally {
      vi.useRealTimers();
    }
  });

  it('two taps on the same action (ticked, then unticked while waiting) go one after the other, and the newer one wins', async () => {
    vi.useFakeTimers();
    try {
      const order: string[] = [];
      slow(1000, (task, done) => { order.push(`${task}:${done}`); return { error: null }; });
      const at = Date.now();
      queueTick({ userId: 'u', taskId: 'a', day, done: true }, new Date(at));
      queueTick({ userId: 'u', taskId: 'b', day, done: true }, new Date(at + 1));
      queueTick({ userId: 'u', taskId: 'a', day, done: false }, new Date(at + 2));
      void flushTicks('u');
      await vi.advanceTimersByTimeAsync(1000);
      // a's untick hasn't started: it waits for a's tick, while b went beside it.
      expect(order.sort()).toEqual(['a:true', 'b:true']);
      await vi.advanceTimersByTimeAsync(1000);
      expect(order.at(-1)).toBe('a:false');
      expect(pendingFor('u', day).size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the line drops halfway: what was taken leaves, nothing else is lost, and the next try sends the rest once each', async () => {
    let calls = 0;
    rpc.mockImplementation(() => Promise.resolve(++calls <= 3 ? { error: null } : { error: { message: 'TypeError: Failed to fetch' } }));
    const at = Date.now();
    for (let i = 0; i < 8; i += 1) queueTick({ userId: 'u', taskId: `t${i}`, day, done: true }, new Date(at + i));
    const first = await flushTicks('u');
    expect(first.offline).toBe(true);
    const left = pendingFor('u', day).size;
    expect(first.sent + left).toBe(8);
    rpc.mockReset();
    rpc.mockResolvedValue({ error: null });
    const ids = new Set<string>();
    rpc.mockImplementation((_fn: string, args: { p_mutation: string }) => { ids.add(args.p_mutation); return Promise.resolve({ error: null }); });
    expect((await flushTicks('u')).sent).toBe(left);
    expect(ids.size).toBe(left);
    expect(anyWaiting('u')).toBe(false);
  });

  it('a tap made while a send is under way is kept and sent next (G-03), never dropped', async () => {
    vi.useFakeTimers();
    try {
      slow(2000);
      queueTick({ userId: 'u', taskId: 'a', day, done: true });
      const running = flushTicks('u');
      await vi.advanceTimersByTimeAsync(500);
      queueTick({ userId: 'u', taskId: 'b', day, done: true });
      const next = flushTicks('u');
      await vi.advanceTimersByTimeAsync(4000);
      expect((await running).sent + (await next).sent).toBe(2);
      expect(anyWaiting('u')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('TICK-WAITING part 3: one more try as the page closes', () => {
  it('sends the newest tap of each waiting action with keepalive, and keeps them all queued', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example.test');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
    window.localStorage.setItem('wmt-auth', JSON.stringify({ access_token: 'made-up-token' }));
    const { sendTicksOnClose } = await import('./ticks');
    const at = Date.now();
    queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: true }, new Date(at));
    queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: false }, new Date(at + 1));
    queueTick({ userId: 'u', taskId: 'b', day: '2027-03-10', done: true }, new Date(at + 2));
    queueTick({ userId: 'someone-else', taskId: 'c', day: '2027-03-10', done: true }, new Date(at + 3));
    const send = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 204 }));
    expect(sendTicksOnClose('u', at + 10, send as unknown as typeof fetch)).toBe(2);
    const bodies = send.mock.calls.map((c) => JSON.parse((c[1] as RequestInit).body as string));
    expect(bodies.map((b) => `${b.p_task}:${b.p_done}`).sort()).toEqual(['a:false', 'b:true']);
    expect(send.mock.calls.every((c) => (c[1] as RequestInit).keepalive === true && String(c[0]).endsWith('/rest/v1/rpc/set_task_done'))).toBe(true);
    expect(pendingFor('u', '2027-03-10').size).toBe(2); // still queued: the next open sends them, once each
    vi.unstubAllEnvs();
  });

  it('with no saved sign-in it sends nothing', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example.test');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
    const { sendTicksOnClose } = await import('./ticks');
    queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: true });
    const send = vi.fn();
    expect(sendTicksOnClose('u', Date.now(), send as unknown as typeof fetch)).toBe(0);
    expect(send).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});

describe('TICK-WAITING part 2: which ticks have waited', () => {
  it('the actions whose newest tap has waited 5 seconds, not newer ones, not held ones, not another day', async () => {
    const { waitingFor } = await import('./ticks');
    const at = Date.parse('2027-03-10T12:00:00Z');
    queueTick({ userId: 'u', taskId: 'old', day: '2027-03-10', done: true }, new Date(at - 6000));
    queueTick({ userId: 'u', taskId: 'new', day: '2027-03-10', done: true }, new Date(at - 2000));
    queueTick({ userId: 'u', taskId: 'retapped', day: '2027-03-10', done: true }, new Date(at - 9000));
    queueTick({ userId: 'u', taskId: 'retapped', day: '2027-03-10', done: false }, new Date(at - 1000));
    queueTick({ userId: 'u', taskId: 'yesterday', day: '2027-03-09', done: true }, new Date(at - 9000));
    expect([...waitingFor('u', '2027-03-10', 5000, at)]).toEqual(['old']);
  });
});

// Eleven ticks, and the second request got no answer: the other nine were never sent, however often it was tried, until the app was opened again.
describe('TICK-LIMIT: a request that never answers', () => {
  it('the other actions go on; after 15 seconds the stuck one waits for the next try, with the id it always had', async () => {
    vi.useFakeTimers();
    try {
      const sent: string[] = [];
      let calls = 0;
      rpc.mockImplementation((_fn: string, args: { p_mutation: string }) => {
        sent.push(args.p_mutation);
        return ++calls === 2 ? new Promise(() => undefined) : Promise.resolve({ error: null });
      });
      const at = Date.now();
      for (let i = 0; i < 11; i += 1) queueTick({ userId: 'u', taskId: `t${i}`, day: '2027-03-10', done: true }, new Date(at + i));
      const first = flushTicks('u');
      await vi.advanceTimersByTimeAsync(TICK_LIMIT_MS);
      // c568: a time limit is not a lost connection.
      expect(await first).toMatchObject({ sent: 10, offline: false });
      expect(pendingFor('u', '2027-03-10').size).toBe(1);
      expect(await flushTicks('u')).toMatchObject({ sent: 1, offline: false });
      expect(anyWaiting('u')).toBe(false);
      expect(sent.at(-1), 'the same tick again, not a new one').toBe(sent[1]);
      expect(new Set(sent).size).toBe(11);
    } finally {
      vi.useRealTimers();
    }
  });

  it('four stuck requests (every worker) hold back only their own actions: the rest go after 15 seconds', async () => {
    vi.useFakeTimers();
    try {
      const stuck = new Set(['t0', 't1', 't2', 't3']);
      rpc.mockImplementation((_fn: string, args: { p_task: string }) => (stuck.has(args.p_task) ? new Promise(() => undefined) : Promise.resolve({ error: null })));
      const at = Date.now();
      for (let i = 0; i < 8; i += 1) queueTick({ userId: 'u', taskId: `t${i}`, day: '2027-03-10', done: true }, new Date(at + i));
      // A newer tap on a stuck action waits behind it, so the server still ends with the newer one.
      queueTick({ userId: 'u', taskId: 't0', day: '2027-03-10', done: false }, new Date(at + 9));
      let result: Awaited<ReturnType<typeof flushTicks>> | undefined;
      void flushTicks('u').then((r) => { result = r; });
      await vi.advanceTimersByTimeAsync(TICK_LIMIT_MS - 1);
      expect(result).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(result).toMatchObject({ sent: 4, offline: false });
      expect(rpc.mock.calls.filter(([, a]) => a.p_task === 't0')).toHaveLength(1);
      expect(pendingFor('u', '2027-03-10').size).toBe(4);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a lost connection still stops everything', async () => {
    let calls = 0;
    rpc.mockImplementation(() => Promise.resolve(++calls === 1 ? { error: { message: 'TypeError: Failed to fetch' } } : { error: null }));
    const at = Date.now();
    for (let i = 0; i < 8; i += 1) queueTick({ userId: 'u', taskId: `t${i}`, day: '2027-03-10', done: true }, new Date(at + i));
    const result = await flushTicks('u');
    expect(result.offline).toBe(true);
    // Only the ones already on their way when it failed; nothing new starts.
    expect(rpc.mock.calls.length).toBeLessThanOrEqual(AT_ONCE);
    expect(pendingFor('u', '2027-03-10').size).toBe(8 - result.sent);
  });

  it('an answer that comes in time leaves no timer behind', async () => {
    vi.useFakeTimers();
    try {
      rpc.mockResolvedValue({ error: null });
      queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: true });
      await flushTicks('u');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a tick held because something is overdue waits for that, not for the connection', async () => {
    rpc.mockResolvedValue({ error: { message: 'ticking_blocked' } });
    queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: true, spaceId: 's' });
    expect(waitingToSend('u')).toBe(true);
    await flushTicks('u');
    expect(anyWaiting('u')).toBe(true);
    expect(waitingToSend('u')).toBe(false);
  });
});

describe('SYNC-LATER part B: earlier days', () => {
  it('counts what waits from earlier days, by day, oldest first, and leaves today out', () => {
    queueTick({ userId: 'u', taskId: 'a', day: '2027-03-12', done: true });
    queueTick({ userId: 'u', taskId: 'b', day: '2027-03-10', done: true });
    queueTick({ userId: 'u', taskId: 'c', day: '2027-03-10', done: true });
    queueTick({ userId: 'u', taskId: 'd', day: '2027-03-13', done: true });
    queueTick({ userId: 'other', taskId: 'e', day: '2027-03-10', done: true });
    expect(waitingBefore('u', '2027-03-13')).toEqual([{ day: '2027-03-10', n: 2 }, { day: '2027-03-12', n: 1 }]);
  });

  it('says, for each day, how many reached us and the day as the server last gave it back', async () => {
    // The same action's two taps go in order; the other day's goes alongside.
    rpc.mockImplementation((_fn: string, args: { p_task: string; p_done: boolean }) =>
      Promise.resolve({ data: { status: args.p_task === 'b' ? null : args.p_done ? 'missed' : 'met' }, error: null }));
    const at = Date.parse('2027-03-13T09:00:00Z');
    queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: true }, new Date(at - 3000));
    queueTick({ userId: 'u', taskId: 'a', day: '2027-03-10', done: false }, new Date(at - 2000));
    queueTick({ userId: 'u', taskId: 'b', day: '2027-03-13', done: true }, new Date(at - 1000));
    const result = await flushTicks('u', at);
    expect(result.days).toEqual([{ day: '2027-03-10', sent: 2, status: 'met' }, { day: '2027-03-13', sent: 1, status: null }]);
  });
});
