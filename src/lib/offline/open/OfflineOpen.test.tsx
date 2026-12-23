import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, useAuth, type AuthState } from '../../auth/context';
import { mySpacesKey, type MySpace } from '../../spaces';
import { myDayKey, type MyDay } from '../../today';
import { profileKey, type Profile } from '../../you';
import { useOfflineNow } from './context';
import { saveCopies } from './copy';
import { OfflineOpen, STORE_WAIT_MS } from './OfflineOpen';
import { SLOW_OPEN_MS } from './OfflineWork';
import { OPEN_DAYS, acceptSignIn, endPass } from './pass';
import { standIn, type StandIn } from './standIn';

const freshAccessToken = vi.fn(async () => null as string | null);
vi.mock('../../auth/session', () => ({ freshAccessToken: () => freshAccessToken() }));

const user = { id: 'u1', email: 'u1@example.test' };
const spaces: MySpace[] = [{ id: 's1', slug: 'wmt', name: 'WMT', role: 'member' }];
const day = (title = 'Walk', now = '2027-01-10T08:00:00Z'): MyDay => ({
  day: '2027-01-10', now, lock_at: '2027-01-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [{ id: 'a', title, anchor: 'any_time', at_time: null, must: false, goal_id: 'g', pillar: 'health', done: false }],
  result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, family: null, has_goals: true, plan_month: null,
});
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const RECONNECTING: AuthState = { status: 'reconnecting', user: null };
const LOADING: AuthState = { status: 'loading', user: null };
const SIGNED_IN: AuthState = { status: 'signed-in', user };
const SIGNED_OUT: AuthState = { status: 'signed-out', user: null };

function Screen({ client }: { client: QueryClient }) {
  const auth = useAuth();
  const { openedHere } = useOfflineNow();
  return <p data-testid="s">{auth.status} {auth.user?.id ?? '-'} {openedHere ? 'from the phone' : ''} {client.getQueryData<MyDay>(myDayKey('s1', 'u1'))?.tasks[0]?.title ?? 'no day'}</p>;
}
const shown = () => screen.getByTestId('s').textContent?.replace(/\s+/g, ' ');
function show(kit: StandIn, auth: AuthState, client = newClient()) {
  const tree = (state: AuthState) => (
    <QueryClientProvider client={client}><AuthContext.Provider value={state}><OfflineOpen open={kit.open}><Screen client={client} /></OfflineOpen></AuthContext.Provider></QueryClientProvider>
  );
  const view = render(tree(auth));
  return { client, to: (state: AuthState) => view.rerender(tree(state)) };
}
/** React commits at the end of an act, so what it starts (a timer) needs a second one to run. */
const wait = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(0); }); await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
let online = true;
const line = (up: boolean) => { online = up; window.dispatchEvent(new Event(up ? 'online' : 'offline')); };

/** A phone she used yesterday: signed in, accepted by the server, with a copy of her day. */
async function usedPhone(): Promise<StandIn> {
  const kit = standIn();
  window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r', user }));
  acceptSignIn('u1');
  const client = newClient();
  client.setQueryData(mySpacesKey('u1'), spaces);
  client.setQueryData(myDayKey('s1', 'u1'), day());
  await saveCopies(await kit.openStore('u1'), client, Date.now());
  return kit;
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-01-10T09:00:00Z') });
  window.localStorage.clear(); window.sessionStorage.clear(); freshAccessToken.mockClear();
  online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('OFFLINE-2: opening with no connection', () => {
  it('opens Today from the phone instead of "Reconnecting"', async () => {
    const kit = await usedPhone();
    show(kit, RECONNECTING);
    expect(shown()).toContain('loading');
    await wait();
    expect(shown()).toBe('signed-in u1 from the phone Walk');
  });

  it('opened from the phone, the app’s one sending loop runs, and stops when she leaves', async () => {
    const kit = await usedPhone();
    const stop = vi.fn();
    const keepSending = vi.fn(() => stop);
    const client = newClient();
    const tree = (state: AuthState) => <QueryClientProvider client={client}><AuthContext.Provider value={state}><OfflineOpen open={kit.open} keepSending={keepSending}><Screen client={client} /></OfflineOpen></AuthContext.Provider></QueryClientProvider>;
    const view = render(tree(RECONNECTING));
    await wait();
    expect(keepSending.mock.calls).toEqual([['u1', client]]);
    expect(stop).not.toHaveBeenCalled();
    view.rerender(tree(SIGNED_OUT));
    await wait();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('at once when the phone says it has no connection, without waiting for the sign-in to give up', async () => {
    const kit = await usedPhone();
    online = false;
    show(kit, LOADING);
    await wait();
    expect(shown()).toContain('from the phone Walk');
    // The connection is back while the sign-in is still being checked: Today stays.
    act(() => line(true));
    await wait();
    expect(shown()).toContain('from the phone Walk');
  });

  it('a refused sign-in never opens anything', async () => {
    const kit = await usedPhone();
    endPass();
    show(kit, RECONNECTING);
    await wait();
    expect(shown()).toBe('reconnecting - no day');
  });

  it('refused while the copy was being read: still nothing', async () => {
    const kit = await usedPhone();
    const open = kit.openStore;
    kit.openStore = async (id) => {
      const store = await open(id);
      const copy = store.copy.bind(store);
      store.copy = async (spaceId, name) => { const found = await copy<never>(spaceId, name); endPass(); return found; };
      return store;
    };
    show(kit, RECONNECTING);
    await wait();
    expect(shown()).toBe('reconnecting - no day');
  });

  it('nor signed in with a token that still has minutes to run, once a refresh was refused', async () => {
    const kit = await usedPhone();
    endPass();
    online = false;
    show(kit, SIGNED_IN);
    await wait(SLOW_OPEN_MS + 1);
    expect(shown()).toContain('no day');
  });

  it('a phone with no copy, or whose storage never answers, says "Reconnecting" as before', async () => {
    const kit = await usedPhone();
    kit.put('u1', { copies: {} });
    show(kit, RECONNECTING);
    await wait();
    expect(shown()).toContain('reconnecting');
    cleanup();
    const hung = await usedPhone();
    hung.open = () => new Promise(() => undefined);
    show(hung, RECONNECTING);
    await wait(STORE_WAIT_MS + 1);
    expect(shown()).toContain('reconnecting');
  });

  it(`closes again when the ${OPEN_DAYS} days run out while it's open`, async () => {
    const kit = await usedPhone();
    show(kit, RECONNECTING);
    await wait();
    await wait(OPEN_DAYS * 86_400_000 + 30_000);
    expect(shown()).toBe('reconnecting - no day');
  });

  it('connected but slow: the copy comes after a few seconds, and never over a newer day', async () => {
    const kit = await usedPhone();
    show(kit, SIGNED_IN);
    await wait(SLOW_OPEN_MS - 1);
    expect(shown()).toContain('no day');
    cleanup();
    const { client } = show(kit, SIGNED_IN);
    client.setQueryData(mySpacesKey('u1'), spaces);
    client.setQueryData(myDayKey('s1', 'u1'), day('Newer', '2027-01-10T09:00:00Z'));
    await wait(SLOW_OPEN_MS + 1);
    expect(client.getQueryData<MyDay>(myDayKey('s1', 'u1'))?.tasks[0]?.title).toBe('Newer');
  });

  it('back online: tries the sign-in again, then reads everything afresh, with no reload', async () => {
    const kit = await usedPhone();
    online = false;
    const { client, to } = show(kit, RECONNECTING);
    await wait();
    expect(freshAccessToken).not.toHaveBeenCalled();
    act(() => line(true));
    expect(freshAccessToken).toHaveBeenCalledTimes(1);
    const again = vi.spyOn(client, 'invalidateQueries');
    to(SIGNED_IN);
    await wait();
    expect(again).toHaveBeenCalled();
    expect(shown()).toBe('signed-in u1 Walk');
  });

  it('back online, and the server refuses: signed out, the copy gone, her unsent work kept', async () => {
    const kit = await usedPhone();
    const { client, to } = show(kit, RECONNECTING);
    kit.answer = () => ({ status: 'offline' });
    await (await kit.openStore('u1')).addTick('s1', { taskId: 'a', day: '2027-01-10', done: true });
    window.localStorage.setItem('wmt.offline.members', '["u1"]');
    await wait();
    endPass(); window.localStorage.removeItem('wmt-auth');
    to(SIGNED_OUT);
    await wait();
    expect(shown()).toBe('signed-out - no day');
    expect(client.getQueryData(myDayKey('s1', 'u1'))).toBeUndefined();
    expect(kit.peek('u1').copies).toEqual({});
    expect(kit.peek('u1').waiting).toHaveLength(1);
  });
});

describe('OFFLINE-2: what is kept', () => {
  const fill = (client: QueryClient, over: Partial<Profile> = {}) => {
    client.setQueryData(mySpacesKey('u1'), spaces);
    client.setQueryData(profileKey('u1'), { id: 'u1', first_name: 'Amina', deletion_requested_at: null, ...over });
    client.setQueryData(myDayKey('s1', 'u1'), { ...day(), excused: { ends_on: '2027-01-14' } });
  };
  it('keeps Today on her own phone', async () => {
    const kit = standIn();
    window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r', user }));
    fill(show(kit, SIGNED_IN).client);
    await wait(1000);
    expect(Object.keys(kit.peek('u1').copies).sort()).toEqual(['/mine', 's1/today']);
  });
  it('OFFLINE-5: keeps nothing on a device marked as shared, and drops what was there', async () => {
    const kit = await usedPhone();
    window.sessionStorage.setItem('wmt-auth', window.localStorage.getItem('wmt-auth')!);
    window.localStorage.removeItem('wmt-auth');
    fill(show(kit, SIGNED_IN).client);
    await wait(1000);
    expect(kit.peek('u1').copies).toEqual({});
  });
  it('keeps nothing for an account being deleted', async () => {
    const kit = await usedPhone();
    fill(show(kit, SIGNED_IN).client, { deletion_requested_at: '2027-01-10T08:59:00Z' });
    await wait(1000);
    expect(kit.peek('u1').copies).toEqual({});
  });
  it('a tick on the screen doesn’t make the day look newer than it is', async () => {
    const kit = standIn();
    window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r', user }));
    const { client } = show(kit, SIGNED_IN);
    fill(client);
    await wait(1000);
    const first = (kit.peek('u1').copies['s1/today']!.value as { at: number }).at;
    await wait(60_000);
    client.setQueryData<MyDay>(myDayKey('s1', 'u1'), (d) => d && { ...d, tasks: d.tasks.map((t) => ({ ...t, done: true })) });
    await wait(1000);
    const copy = kit.peek('u1').copies['s1/today']!.value as { at: number; day: MyDay };
    expect(copy.at).toBe(first);
    expect(copy.day.tasks[0]?.done).toBe(true);
  });
});
