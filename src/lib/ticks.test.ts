import { beforeEach, describe, expect, it, vi } from 'vitest';
import { anyWaiting, flushTicks, pendingFor, queueTick, TICK_LIMIT_MS, waitingToSend } from './ticks';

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
      p_task: 'a', p_day: '2027-03-10', p_done: true, p_mutation: expect.any(String), p_ticked_at: '2027-03-10T08:00:00.000Z',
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

// Eleven ticks, and the second request got no answer: the other nine were never sent, however often it was tried, until the app was opened again.
describe('TICK-LIMIT: a request that never answers', () => {
  it('waits 15 seconds, then the next try sends every tick, each with the id it always had', async () => {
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
      expect(await first).toMatchObject({ sent: 1, offline: true });
      expect(pendingFor('u', '2027-03-10').size).toBe(10);
      expect(await flushTicks('u')).toMatchObject({ sent: 10, offline: false });
      expect(anyWaiting('u')).toBe(false);
      expect(sent[2], 'the same tick again, not a new one').toBe(sent[1]);
      expect(new Set(sent).size).toBe(11);
    } finally {
      vi.useRealTimers();
    }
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
