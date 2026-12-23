import 'fake-indexeddb/auto';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isBusy } from '../../app/appUpdate';
import { openOffline } from '../../lib/offline';
import { OLD_TAB_MS } from '../../lib/offline/run';
import type { Outcome, Send } from '../../lib/offline/types';
import * as ticks from '../../lib/ticks';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// OFFLINE-1, with the switch on: Today and its real store. Only the server is made up.
const server = vi.hoisted(() => {
  vi.stubEnv('VITE_OFFLINE', 'true');
  return { got: [] as unknown[], answer: null as unknown };
});
vi.mock('../../lib/offline/transport', () => ({
  toServer: async (_member: string, send: Send) => {
    server.got.push(send);
    return (server.answer as (s: Send) => Outcome | Promise<Outcome>)(send);
  },
}));
const got = server.got as Send[];
const answers = (f: (send: Send) => Outcome | Promise<Outcome>) => { server.answer = f; };

const day = new Date().toISOString().slice(0, 10);
const today = (done: string[] = []): MyDay => ({
  day, now: new Date().toISOString(), lock_at: new Date(Date.now() + 36e5).toISOString(), time_zone: 'UTC', standard_pct: 80,
  tasks: ['Call Mum', 'Read 2 pages'].map((title, i) => ({ id: `t${i + 1}`, title, anchor: 'any_time' as const, at_time: null, must: false, goal_id: 'g1', pillar: 'faith' as const, done: done.includes(`t${i + 1}`) })),
  result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 },
  family: null, has_goals: true, plan_month: null,
});
const key = myDayKey(TEST_SPACE.id, TEST_USER.id);
function open(data = today()) {
  const view = renderApp('/today');
  view.queryClient.setQueryData(key, data);
  return view;
}
const box = async (name: RegExp) => screen.findByRole('checkbox', { name });
async function isDone(name: RegExp) {
  // Ticked actions fold into one line; opened, they can be read.
  const line = screen.queryByRole('button', { name: /^\d+ done/ });
  if (line?.getAttribute('aria-expanded') === 'false') act(() => line.click());
  return (await box(name)).getAttribute('aria-checked') === 'true';
}
async function tap(name: RegExp, yes: RegExp = /Yes/) {
  const user = userEvent.setup();
  await user.click(await box(name));
  await user.click(await screen.findByRole('button', { name: yes }));
}
const realOpen = IDBFactory.prototype.open;
const realSetItem = Storage.prototype.setItem;

beforeEach(() => {
  localStorage.clear();
  got.length = 0;
  answers(() => ({ status: 'sent' }));
});
afterEach(async () => {
  IDBFactory.prototype.open = realOpen;
  Storage.prototype.setItem = realSetItem;
  await (await openOffline(TEST_USER.id)).store.clear();
});

describe('OFFLINE-1: Today on the phone’s store', () => {
  it('a tick shows at once, goes to the server once, and stays when the server has it', async () => {
    const old = vi.spyOn(ticks, 'queueTick');
    const view = open();
    await tap(/Call Mum/);
    expect(await isDone(/Call Mum/)).toBe(true);
    await waitFor(() => expect(got).toMatchObject([{ kind: 'tick', taskId: 't1', day, done: true, spaceId: TEST_SPACE.id }]));
    await waitFor(() => expect(view.queryClient.getQueryData<MyDay>(key)?.tasks[0]?.done).toBe(true));
    expect(await isDone(/Call Mum/)).toBe(true);
    expect(old).not.toHaveBeenCalled();
    expect(localStorage.getItem('wmt.pending-ticks.v1')).toBeNull();
  });

  it('the tap is on the phone in the moment it’s made', async () => {
    open();
    await box(/Call Mum/);
    act(() => { screen.getByRole('checkbox', { name: /Call Mum/ }).click(); });
    const yes = await screen.findByRole('button', { name: /Yes/ });
    act(() => { yes.click(); });
    // Nothing was waited for since: the page could go now.
    expect(JSON.stringify({ ...localStorage })).toContain('t1');
    await waitFor(() => expect(got).toHaveLength(1));
  });

  it('no connection: it stays through a restart, says nothing is wrong, and goes later', async () => {
    answers(() => ({ status: 'offline' }));
    const first = open();
    await tap(/Call Mum/);
    await waitFor(async () => expect(await (await openOffline(TEST_USER.id)).store.waiting()).toHaveLength(1));
    first.unmount();
    // jsdom has no Web Locks: closed in the middle of a send, the next page would wait for its lease to run out.
    const { store, sender } = await openOffline(TEST_USER.id);
    await sender.flush();
    store.close();

    open();
    await waitFor(async () => expect(await isDone(/Call Mum/)).toBe(true));
    expect(screen.queryByText('Not saved')).toBeNull();
    answers(() => ({ status: 'sent' }));
    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(async () => expect(await (await openOffline(TEST_USER.id)).store.waiting()).toEqual([]));
    expect(await isDone(/Call Mum/)).toBe(true);
    expect(new Set(got.map((s) => s.id)).size).toBe(1);
  });

  it('ticks from the old queue show, and go once', async () => {
    ticks.queueTick({ userId: TEST_USER.id, taskId: 't2', day, done: true });
    answers(() => ({ status: 'offline' }));
    open();
    await waitFor(async () => expect(await isDone(/Read 2 pages/)).toBe(true));
    answers(() => ({ status: 'sent' }));
    got.length = 0;
    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(got).toHaveLength(1));
    await waitFor(async () => expect(await (await openOffline(TEST_USER.id)).store.waiting()).toEqual([]));
    expect(got).toHaveLength(1);
  });

  it('a tab with the version from before the store: the day follows it, and a tick it leaves behind goes', async () => {
    const { queryClient } = open();
    await tap(/Call Mum/);
    await waitFor(async () => expect(await (await openOffline(TEST_USER.id)).store.waiting()).toEqual([]));
    await act(() => new Promise((resolve) => { setTimeout(resolve, 500); })); // The app's own sending is done.
    got.length = 0;
    const readAgain = vi.spyOn(queryClient, 'invalidateQueries');
    const left = JSON.stringify([{ id: 'other-tab', userId: TEST_USER.id, taskId: 't2', day, done: true, tickedAt: new Date().toISOString() }]);
    localStorage.setItem('wmt.pending-ticks.v1', left);
    window.dispatchEvent(new StorageEvent('storage', { key: 'wmt.pending-ticks.v1', oldValue: null, newValue: left }));
    await waitFor(() => expect(readAgain).toHaveBeenCalledWith({ queryKey: key.slice(0, 1) }));
    expect(got).toEqual([]);
    await waitFor(() => expect(got.map((s) => s.id)).toEqual(['other-tab']), { timeout: OLD_TAB_MS + 3000 });
  }, 15_000);

  it('refused: the tick goes back, and Today says why', async () => {
    answers(() => ({ status: 'refused', reason: 'day_locked' }));
    open();
    await tap(/Call Mum/);
    expect(await screen.findByText("A tick wasn't saved: that day had already locked.")).toBeTruthy();
    await waitFor(async () => expect(await isDone(/Call Mum/)).toBe(false));
  });

  it('a read from before the tick was taken can’t take it off the screen', async () => {
    const view = open();
    let let_go = () => {};
    answers(() => new Promise((resolve) => { let_go = () => resolve({ status: 'sent' }); }));
    await tap(/Call Mum/);
    await waitFor(() => expect(got).toHaveLength(1));
    void view.queryClient.fetchQuery({ queryKey: key, queryFn: () => new Promise<MyDay>((resolve) => { setTimeout(() => resolve(today()), 60); }) }).catch(() => undefined);
    act(() => let_go());
    const seen: boolean[] = [];
    for (let i = 0; i < 15; i += 1) {
      await act(() => new Promise((r) => { setTimeout(r, 10); }));
      seen.push(await isDone(/Call Mum/));
    }
    expect(seen).not.toContain(false);
  });

  it('nothing can be written on the phone: "Not saved" on that action alone, no reload for an update, and Retry sends it', async () => {
    IDBFactory.prototype.open = () => { throw new DOMException('no', 'SecurityError'); };
    Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
    answers(() => ({ status: 'offline' }));
    open();
    await tap(/Call Mum/);
    expect(await screen.findByText('Not saved')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry saving Read 2 pages' })).toBeNull();
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    await waitFor(() => expect(isBusy()).toBe(true));
    answers(() => ({ status: 'sent' }));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry saving Call Mum' }));
    await waitFor(() => expect(screen.queryByText('Not saved')).toBeNull());
    expect(await isDone(/Call Mum/)).toBe(true);
    await waitFor(() => expect(isBusy()).toBe(false));
  });

  it('another member’s waiting ticks don’t show or go', async () => {
    const other = (await openOffline('someone-else')).store;
    await other.addTick(TEST_SPACE.id, { taskId: 't1', day, done: true });
    open();
    await tap(/Read 2 pages/);
    await waitFor(() => expect(got).toHaveLength(1));
    expect(await isDone(/Call Mum/)).toBe(false);
    expect(await other.waiting()).toHaveLength(1);
    await other.clear();
  });
});
