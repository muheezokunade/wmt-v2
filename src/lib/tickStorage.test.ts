import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// TICK-STORAGE (second audit, High): a tap that couldn't be written to the phone's storage vanished: nothing was sent
// and nothing was said. Each test loads the module afresh, as a page load does.
const rpc = vi.fn();
vi.mock('./supabase', () => ({ supabase: () => ({ rpc }) }));

const KEY = 'wmt.pending-ticks.v1';
const DAY = '2027-03-10';
const load = async () => { vi.resetModules(); return import('./ticks'); };
const tap = (taskId: string, done = true) => ({ userId: 'u', taskId, day: DAY, done });
const offline = { error: { message: 'TypeError: Failed to fetch' } };

/** A phone whose storage is full: reads work, writes throw. */
const full = () => vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
/** A browser that blocks storage: nothing works. */
const blocked = () => {
  const no = () => { throw new DOMException('denied', 'SecurityError'); };
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(no);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(no);
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(no);
};

beforeEach(() => { window.localStorage.clear(); rpc.mockReset(); });
afterEach(() => vi.restoreAllMocks());

describe('TICK-STORAGE: a tap is never lost without saying so', () => {
  for (const [name, broken] of [['full', full], ['blocked', blocked]] as const) {
    it(`${name} storage, online: the tick still goes to the server, once`, async () => {
      const ticks = await load();
      broken();
      rpc.mockResolvedValue({ error: null });
      const { tick, saved } = ticks.queueTick(tap('a'));
      expect(saved, 'the caller is told it is not on the phone').toBe(false);
      expect(ticks.pendingFor('u', DAY)).toEqual(new Map([['a', true]]));
      expect(ticks.unsavedFor('u', DAY)).toEqual(new Set(['a']));
      expect(await ticks.flushTicks('u')).toMatchObject({ sent: 1, offline: false });
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc.mock.calls[0]?.[1]).toMatchObject({ p_task: 'a', p_done: true, p_mutation: tick.id });
      expect(ticks.pendingFor('u', DAY).size).toBe(0);
      expect(ticks.unsavedFor('u', DAY).size).toBe(0);
    });

    it(`${name} storage, offline: it stays on the screen as not saved, and a retry sends the same tick`, async () => {
      const ticks = await load();
      broken();
      rpc.mockResolvedValueOnce(offline).mockResolvedValueOnce({ error: null });
      ticks.queueTick(tap('a'));
      expect(await ticks.flushTicks('u')).toMatchObject({ sent: 0, offline: true });
      expect(ticks.unsavedFor('u', DAY)).toEqual(new Set(['a']));
      expect(await ticks.flushTicks('u')).toMatchObject({ sent: 1 });
      expect(rpc.mock.calls[0]?.[1].p_mutation).toBe(rpc.mock.calls[1]?.[1].p_mutation);
      expect(ticks.unsavedFor('u', DAY).size).toBe(0);
    });
  }

  it('once there is room again, a waiting tick is written down and is no longer "not saved"', async () => {
    const ticks = await load();
    const spy = full();
    rpc.mockResolvedValue(offline);
    ticks.queueTick(tap('a'));
    spy.mockRestore();
    await ticks.flushTicks('u');
    expect(ticks.unsavedFor('u', DAY).size).toBe(0);
    expect(ticks.pendingFor('u', DAY)).toEqual(new Map([['a', true]]));
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? '[]')).toHaveLength(1);
  });

  it('storage fills up after the first tap: both are kept, sent in order, and neither comes back', async () => {
    const ticks = await load();
    rpc.mockResolvedValue({ error: null });
    expect(ticks.queueTick(tap('a'), new Date('2027-03-10T08:00:00Z')).saved).toBe(true);
    full();
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new DOMException('denied'); });
    expect(ticks.queueTick(tap('a', false), new Date('2027-03-10T08:01:00Z')).saved).toBe(false);
    expect(ticks.pendingFor('u', DAY).get('a'), 'the newest tap wins').toBe(false);
    expect(await ticks.flushTicks('u', Date.parse('2027-03-10T09:00:00Z'))).toMatchObject({ sent: 2 });
    expect(rpc.mock.calls.map((c) => c[1].p_done)).toEqual([true, false]);
    // The sent tick couldn't be cleared from the phone. It mustn't be shown over the server's copy, or sent again.
    expect(ticks.pendingFor('u', DAY).size).toBe(0);
    await ticks.flushTicks('u', Date.parse('2027-03-10T09:01:00Z'));
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('a browser that accepts the write but keeps nothing counts as not saved', async () => {
    const ticks = await load();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => undefined);
    expect(ticks.queueTick(tap('a')).saved).toBe(false);
  });

  it('reload before the server answers: a saved tick is sent again with the same id; an unsaved one was never called saved', async () => {
    let ticks = await load();
    rpc.mockResolvedValue(offline);
    const kept = ticks.queueTick(tap('a'));
    await ticks.flushTicks('u');
    ticks = await load(); // the reload
    expect(ticks.pendingFor('u', DAY)).toEqual(new Map([['a', true]]));
    rpc.mockReset();
    rpc.mockResolvedValue({ error: null });
    await ticks.flushTicks('u');
    expect(rpc.mock.calls[0]?.[1].p_mutation).toBe(kept.tick.id);

    full();
    expect(ticks.queueTick(tap('b')).saved).toBe(false);
    expect(ticks.unsavedFor('u', DAY)).toEqual(new Set(['b']));
    ticks = await load();
    expect(ticks.pendingFor('u', DAY).size, 'the screen shows what the server has').toBe(0);
  });
});
