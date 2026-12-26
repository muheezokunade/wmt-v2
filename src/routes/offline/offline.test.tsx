import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../../lib/auth/context';
import { OfflineContext } from '../../lib/offline/open/context';
import { standIn, type StandIn } from '../../lib/offline/open/standIn';
import type { EntrySend, MemberStore, TickSend } from '../../lib/offline/types';
import { mySpacesKey } from '../../lib/spaces';
import { myDayKey } from '../../lib/today';
import { PhoneLine } from './PhoneLine';
import { useLeavePhone } from './useLeavePhone';

vi.hoisted(() => vi.stubEnv('VITE_OFFLINE', 'true'));
const today = new Date().toISOString().slice(0, 10);
const tick = (id: string, taskId = 'a'): TickSend => ({ kind: 'tick', id, taskId, done: true, spaceId: 's1', day: today, madeAt: Date.now(), attempts: 0 });
const entry: EntrySend = {
  kind: 'entry', id: 'e1', spaceId: 's1', day: today, madeAt: Date.now(), attempts: 0,
  entry: { space_id: 's1', day: today, client_id: 'e1', gratitude: 'a private thing' } as unknown as EntrySend['entry'],
};
const names = { '/mine': { value: { spaces: [{ id: 's1' }] }, readAt: 1 }, 's1/today': { value: { titles: { a: 'Walk 6,000 steps' } }, readAt: 1 } };

let online = false;
let store: MemberStore;
async function show(kit: StandIn, end = vi.fn(async () => {}), break_?: (store: MemberStore) => void) {
  store = await kit.openStore('u1');
  break_?.(store);
  const client = new QueryClient();
  client.setQueryData(mySpacesKey('u1'), [{ id: 's1', slug: 'wmt', name: 'WMT', role: 'member' }]);
  client.setQueryData(myDayKey('s1', 'u1'), { day: today, now: '1', time_zone: 'UTC', tasks: [] });
  const done = vi.fn();
  function Out() { const { leave, sheet } = useLeavePhone(end); return <><button onClick={() => void leave(done)}>Sign out</button>{sheet}</>; }
  render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: { id: 'u1', email: 'u1@example.test' } }}>
        <OfflineContext.Provider value={{ store, sender: kit.senderFor(store), openedHere: !online }}><PhoneLine /><Out /></OfflineContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  await act(async () => {});
  return { end, done, out: async () => { await act(async () => { fireEvent.click(screen.getByText('Sign out')); }); } };
}
const kitWith = (what: Parameters<StandIn['put']>[1]) => { const kit = standIn(); kit.put('u1', { copies: names, ...what }); return kit; };

beforeEach(() => { online = false; window.localStorage.clear(); vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('OFFLINE-3: the line', () => {
  it('names what was refused and why, never what she wrote; closing it says she has seen it', async () => {
    const kit = kitWith({ waiting: [entry], refused: [{ send: tick('r1'), reason: 'day_locked', refusedAt: 1 }] });
    await show(kit);
    fireEvent.click(await screen.findByText('See why'));
    const sheet = screen.getByRole('dialog');
    expect(sheet.textContent).toContain('Walk 6,000 steps');
    expect(sheet.textContent).toContain('Your journal entry');
    expect(sheet.textContent).not.toContain('a private thing');
    await act(async () => { fireEvent.click(within(sheet).getByText('Got it')); });
    await waitFor(() => expect(kit.peek('u1').refused).toEqual([]));
    expect(kit.peek('u1').waiting, 'what waits is not touched').toHaveLength(1);
  });

  it('"Not mine" hides the entry for her and deletes nothing', async () => {
    const kit = kitWith({ unclaimed: [{ id: 'x', spaceId: 's1', day: today }] });
    await show(kit);
    fireEvent.click(await screen.findByText('Answer'));
    await act(async () => { fireEvent.click(screen.getByText('Not mine')); });
    await waitFor(() => expect(screen.queryByText('Not mine')).toBeNull());
    expect(kit.peek('u1').unclaimed).toHaveLength(1);
  });

  it('with the switch off it does nothing at all: no timer, no listener, no look at the connection', () => {
    const spies = [vi.spyOn(window, 'setInterval'), vi.spyOn(window, 'addEventListener'), vi.spyOn(navigator, 'onLine', 'get')];
    /** How often the page does each of those, with and without the line on it. */
    const count = (line: boolean) => {
      spies.forEach((spy) => spy.mockClear());
      render(<QueryClientProvider client={new QueryClient()}>{line && <PhoneLine />}</QueryClientProvider>);
      expect(document.body.textContent).toBe('');
      const calls = spies.map((spy) => spy.mock.calls.length);
      cleanup();
      return calls;
    };
    count(false);
    expect(count(true)).toEqual(count(false));
  });
});

describe('OFFLINE-5: signing out', () => {
  it('nothing waiting: signs out at once', async () => {
    const { end, done, out } = await show(kitWith({}));
    await out();
    await waitFor(() => expect(done).toHaveBeenCalledTimes(1));
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('unsent work and no connection: warns, and staying loses nothing', async () => {
    const kit = kitWith({ waiting: [tick('w1'), entry] });
    const { end, out } = await show(kit);
    await out();
    expect((await screen.findByRole('dialog')).textContent).toContain('2 things haven’t been sent');
    await act(async () => { fireEvent.click(screen.getByText('Stay signed in')); });
    expect(end).not.toHaveBeenCalled();
    expect(kit.peek('u1').waiting).toHaveLength(2);
  });

  it('connected: sends first, and then has nothing to warn about', async () => {
    online = true;
    const kit = kitWith({ waiting: [tick('w1')] });
    const said = vi.fn(() => ({ status: 'sent' as const }));
    kit.answer = said;
    const { end, out } = await show(kit);
    await out();
    expect(said).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(end).toHaveBeenCalledTimes(1);
  });

  // The store takes a moment to open, and "Reconnecting" has none at all.
  it.each([[false, 0, 1], [true, 1, 0]])('tapped before the store is open (connected: %s): it is opened, and she is warned all the same', async (connected, sends, warnings) => {
    online = connected;
    window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r', user: { id: 'u1' } }));
    const kit = kitWith({ waiting: [tick('w1')] });
    const said = vi.fn(() => ({ status: 'sent' as const }));
    kit.answer = said;
    const end = vi.fn(async () => {});
    function Out() { const { leave, sheet } = useLeavePhone(end); return <><button onClick={() => void leave(() => {})}>Sign out</button>{sheet}</>; }
    render(<OfflineContext.Provider value={{ store: null, sender: null, openedHere: false, open: kit.open }}><Out /></OfflineContext.Provider>);
    await act(async () => { fireEvent.click(screen.getByText('Sign out')); });
    if (warnings) expect((await screen.findByRole('dialog')).textContent).toContain('1 thing hasn’t been sent');
    else await waitFor(() => expect(end).toHaveBeenCalledTimes(1));
    expect(said).toHaveBeenCalledTimes(sends);
    expect(end).toHaveBeenCalledTimes(1 - warnings);
  });

  it('a phone that can’t say what is waiting is not one with nothing waiting', async () => {
    const kit = kitWith({ waiting: [tick('w1')] });
    const { end, out } = await show(kit, undefined, (s) => { s.waiting = () => Promise.reject(new Error('closed')); });
    await out();
    expect((await screen.findByRole('dialog')).textContent).toContain('We couldn’t check what’s been sent');
    expect(end).not.toHaveBeenCalled();
    expect(kit.peek('u1').waiting).toHaveLength(1);
    await act(async () => { fireEvent.click(screen.getByText('Sign out anyway')); });
    await waitFor(() => expect(end).toHaveBeenCalledTimes(1));
  });

  const begun = (draft: object, focus?: object) => {
    window.localStorage.setItem('wmt-auth', '{"refresh_token":"r"}');
    window.localStorage.setItem('wmt.journal-drafts.v2', JSON.stringify({ u1: { day: today, gratitude: '', reflection: '', ...draft }, u2: { day: today, reflection: 'u2’s words' } }));
    if (focus) window.localStorage.setItem('wmt.quran.focus.v1:s1:u1', JSON.stringify(focus));
  };
  const reading = { goal: {}, session: { startedAt: Date.now(), verses: ['2:1'] } };

  it('a half-written journal entry and an unsaved reading are named before they go, and never what she wrote', async () => {
    online = true;
    begun({ reflection: 'a private thing' }, reading);
    const { end, out } = await show(kitWith({}));
    await out();
    const sheet = await screen.findByRole('dialog');
    expect(sheet.textContent).toContain('2 things aren’t finished');
    expect(sheet.textContent).toContain('Your journal entry, not finished');
    expect(sheet.textContent).toContain('Your Qur’an reading, not saved');
    expect(sheet.textContent).not.toContain('a private thing');
    expect(screen.queryByText('Try sending again'), 'trying again can’t help').toBeNull();
    await act(async () => { fireEvent.click(screen.getByText('Stay signed in')); });
    expect(end).not.toHaveBeenCalled();
    expect(window.localStorage.getItem('wmt.journal-drafts.v2')).toContain('a private thing');
  });

  it('some waiting and some unfinished: one warning for both', async () => {
    begun({ mood: 3 });
    const { out } = await show(kitWith({ waiting: [tick('w1')] }));
    await out();
    const text = (await screen.findByRole('dialog')).textContent;
    expect(text).toContain('2 things haven’t been sent');
    expect(text).toContain('What isn’t finished, you finish yourself.');
  });

  it('an empty draft, another member’s, a session not begun, or a shared phone: no warning', async () => {
    begun({ reflection: '  ' }, { goal: {} });
    const first = await show(kitWith({}));
    await first.out();
    expect(first.end).toHaveBeenCalledTimes(1);
    cleanup();
    begun({ reflection: 'a private thing' });
    window.localStorage.removeItem('wmt-auth');
    const second = await show(kitWith({}));
    await second.out();
    expect(second.end).toHaveBeenCalledTimes(1);
  });
});
