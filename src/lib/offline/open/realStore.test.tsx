// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { StrictMode } from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '../../auth/context';
import { mySpacesKey, type MySpace } from '../../spaces';
import { myDayKey, type MyDay } from '../../today';
import { openQueueStore } from '../store';
import type { Sender } from '../types';
import { notMine, readBox } from './box';
import { useOfflineNow } from './context';
import { dropCopies, saveCopies, showCopies } from './copy';
import { leavePhone, noteMemberHere, tidyPhone } from './leave';
import { OfflineOpen } from './OfflineOpen';
import { acceptSignIn } from './pass';
import type { OpenOffline } from './kit';

// The same parts as the other tests, on OFFLINE-1's own store instead of the stand-in. Nothing is sent.
vi.mock('../../auth/session', () => ({ freshAccessToken: async () => null }));
const idle: Sender = { flush: async () => ({ sent: [], refused: [], stopped: 'offline', waiting: 0 }), start: () => () => undefined };
const open: OpenOffline = async (id) => ({ store: await openQueueStore(id), sender: idle });

const spaces: MySpace[] = [{ id: 's1', slug: 'wmt', name: 'WMT', role: 'member' }];
const day: MyDay = {
  day: '2027-01-10', now: '2027-01-10T08:00:00Z', lock_at: '2027-01-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [{ id: 'a', title: 'Walk', anchor: 'any_time', at_time: null, must: false, goal_id: 'g', pillar: 'health', done: false }],
  result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, family: null, has_goals: true, plan_month: null,
};
let n = 0;
let me = '';
const signedIn = (id: string | null) => (id ? window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r', user: { id, email: 'a@example.test' } })) : window.localStorage.removeItem('wmt-auth'));
async function used() {
  const { store } = await open(me);
  const client = new QueryClient();
  client.setQueryData(mySpacesKey(me), spaces);
  client.setQueryData(myDayKey('s1', me), day);
  expect(await saveCopies(store, client, Date.now())).toBe('s1');
  await store.addTick('s1', { taskId: 'a', day: day.day, done: true });
  return store;
}

beforeEach(() => { window.localStorage.clear(); window.sessionStorage.clear(); me = `u${(n += 1)}`; signedIn(me); acceptSignIn(me); });
afterEach(cleanup);

describe('OFFLINE-2 and 5 on the real store', () => {
  it('keeps the copy, shows it, and names what waits', async () => {
    const store = await used();
    const client = new QueryClient();
    expect(await showCopies(store, client, () => true)).toBe(true);
    expect(client.getQueryData<MyDay>(myDayKey('s1', me))?.tasks[0]?.title).toBe('Walk');
    expect((await readBox(store)).waiting).toMatchObject([{ kind: 'tick', title: 'Walk', onPhone: true }]);
  });

  it('dropping the copies leaves the unsent work', async () => {
    const store = await used();
    await dropCopies(store);
    expect(await showCopies(store, new QueryClient(), () => true)).toBe(false);
    expect(await store.waiting()).toHaveLength(1);
  });

  it('signing out leaves nothing of hers, also when the app is opened again', async () => {
    const store = await used();
    await leavePhone(store, async () => signedIn(null));
    const again = await openQueueStore(me);
    expect(await again.waiting()).toEqual([]);
    expect(await showCopies(again, new QueryClient(), () => true)).toBe(false);
    expect(window.localStorage.getItem('wmt.offline.leaving')).toBeNull();
  });

  it('a refused sign-in: tidying takes the copies, and the store still works when she is back', async () => {
    const store = await used();
    noteMemberHere(me);
    signedIn(null);
    await tidyPhone(open);
    expect(await showCopies(store, new QueryClient(), () => true)).toBe(false);
    await store.addTick('s1', { taskId: 'b', day: day.day, done: true });
    expect(await store.waiting()).toHaveLength(2);
  });

  it('an entry with no owner: "Not mine" hides it and it stays', async () => {
    window.localStorage.setItem('wmt.pending-journal.v1', JSON.stringify([{ space_id: 's1', day: '2027-01-09', client_id: 'c1', gratitude: 'private' }]));
    const { store } = await open(me);
    const [entry] = (await readBox(store)).unclaimed;
    expect(entry).toMatchObject({ day: '2027-01-09' });
    expect(JSON.stringify(entry)).not.toContain('private');
    await notMine(store, entry!.id);
    expect((await readBox(store)).unclaimed).toEqual([]);
    expect(await store.unclaimed()).toHaveLength(1);
  });

  it('opens with no connection, also where React runs everything twice', async () => {
    await used();
    const client = new QueryClient();
    function Screen() { const { store, openedHere } = useOfflineNow(); return <p>{openedHere && store ? 'open' : 'no'}</p>; }
    const state: AuthState = { status: 'reconnecting', user: null };
    render(
      <StrictMode><QueryClientProvider client={client}><AuthContext.Provider value={state}><OfflineOpen open={open}><Screen /></OfflineOpen></AuthContext.Provider></QueryClientProvider></StrictMode>,
    );
    await waitFor(() => expect(screen.getByText('open')).toBeTruthy());
    const { store } = await open(me);
    await act(async () => { await store.addTick('s1', { taskId: 'c', day: day.day, done: true }); });
    expect(await store.waiting()).toHaveLength(2);
  });
});
