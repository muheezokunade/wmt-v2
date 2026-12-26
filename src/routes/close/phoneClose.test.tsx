import 'fake-indexeddb/auto';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDraft, loadDraft } from '../../lib/journalQueue';
import { openOffline } from '../../lib/offline';
import type { EntrySend, Outcome, Send } from '../../lib/offline/types';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// OFFLINE-1, with the switch on: Close your day and its real store. Only the server is made up.
const server = vi.hoisted(() => {
  vi.stubEnv('VITE_OFFLINE', 'true');
  return { got: [] as unknown[], answer: null as unknown };
});
vi.mock('../../lib/offline/transport', () => ({
  toServer: async (_member: string, send: Send) => {
    server.got.push(send);
    return (server.answer as () => Outcome)();
  },
}));
const got = server.got as EntrySend[];
const answers = (outcome: Outcome) => { server.answer = () => outcome; };

const day = new Date().toISOString().slice(0, 10);
const DAY: MyDay = {
  day, now: new Date().toISOString(), lock_at: new Date(Date.now() + 36e5).toISOString(), time_zone: 'UTC', standard_pct: 80,
  tasks: [], result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, family: null, has_goals: true, plan_month: null,
};
async function closeWith(words: string) {
  const user = userEvent.setup();
  const view = renderApp('/today/close');
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), DAY);
  await user.type(await screen.findByLabelText(/grateful/i), words);
  await user.click(screen.getByRole('button', { name: /Close my day/ }));
  return view;
}
const waiting = async () => (await openOffline(TEST_USER.id)).store.waiting();
/** Everything this browser keeps, but the memory of the open page. */
async function onThePhone(): Promise<string> {
  const rows: unknown[] = [];
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise<IDBDatabase>((resolve) => { const r = indexedDB.open(name!); r.onsuccess = () => resolve(r.result); });
    for (const table of db.objectStoreNames) rows.push(await new Promise((resolve) => { const r = db.transaction(table).objectStore(table).getAll(); r.onsuccess = () => resolve(r.result); }));
    db.close();
  }
  return JSON.stringify([rows, { ...localStorage }, { ...sessionStorage }]);
}

beforeEach(() => {
  clearDraft(TEST_USER.id);
  localStorage.clear();
  sessionStorage.clear();
  got.length = 0;
});
afterEach(async () => { await (await openOffline(TEST_USER.id)).store.clear(); });

describe('OFFLINE-1: Close your day on the phone’s store', () => {
  it('sends it and shows the streak; the old queue isn’t used', async () => {
    answers({ status: 'sent', answer: 4 });
    await closeWith('My mother');
    expect(await screen.findByText(/4 days of gratitude/)).toBeTruthy();
    expect(got).toMatchObject([{ kind: 'entry', spaceId: TEST_SPACE.id, day, entry: { gratitude: 'My mother' } }]);
    expect(await waiting()).toEqual([]);
    expect(localStorage.getItem('wmt.pending-journal.v1')).toBeNull();
    expect(localStorage.getItem('wmt.journal-drafts.v2')).toBeNull();
  });

  it('no connection: it’s on the phone, says so, and the draft is gone', async () => {
    answers({ status: 'offline' });
    await closeWith('My mother');
    expect(await screen.findByText(/Saved on this phone/)).toBeTruthy();
    expect(await waiting()).toMatchObject([{ kind: 'entry', entry: { gratitude: 'My mother' } }]);
    expect((await waiting())[0]?.inMemory).toBeUndefined();
    expect(localStorage.getItem('wmt.journal-drafts.v2')).toBeNull();
  });

  it('a shared phone with no connection: the words aren’t on it anywhere, and the member is told', async () => {
    sessionStorage.setItem('wmt.session_only', '1');
    answers({ status: 'offline' });
    await closeWith('A private thing');
    expect(await screen.findByText(/not saved on this phone\. Keep WMT open/)).toBeTruthy();
    expect(screen.queryByText(/Saved on this phone/)).toBeNull();
    expect(await waiting()).toMatchObject([{ inMemory: true, entry: { gratitude: 'A private thing' } }]);
    expect(await onThePhone()).not.toContain('A private thing');
  });

  it('a shared phone: what’s typed is never on it, is still there after another screen, and the member is told', async () => {
    sessionStorage.setItem('wmt.session_only', '1');
    // Typed before the switch was on: it comes off the phone, and isn't lost.
    localStorage.setItem('wmt.journal-drafts.v2', JSON.stringify({ [TEST_USER.id]: { day, gratitude: 'Half', reflection: '' }, other: { day, gratitude: 'Theirs' } }));
    const user = userEvent.setup();
    const open = async () => {
      const view = renderApp('/today/close');
      view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), DAY);
      return { view, field: await screen.findByLabelText<HTMLInputElement>(/grateful/i) };
    };
    const first = await open();
    await waitFor(() => expect(first.field.value).toBe('Half'));
    expect(screen.getByText(/this phone doesn’t keep what you type/)).toBeTruthy();
    await user.type(first.field, ' a thought');
    expect(await onThePhone()).not.toContain('Half');
    expect(await onThePhone()).toContain('Theirs');
    first.view.unmount();
    const again = await open();
    await waitFor(() => expect(again.field.value).toBe('Half a thought'));
    clearDraft(TEST_USER.id); // What signing out does.
    expect(loadDraft(TEST_USER.id, day)).toBeNull();
  });

  it('their own phone: the draft is kept on it as before, and nothing is said', async () => {
    const user = userEvent.setup();
    const view = renderApp('/today/close');
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), DAY);
    await user.type(await screen.findByLabelText(/grateful/i), 'My mother');
    expect(await onThePhone()).toContain('My mother');
    expect(screen.queryByText(/doesn’t keep what you type/)).toBeNull();
  });

  it('refused: says so, and the day isn’t shown as closed', async () => {
    answers({ status: 'refused', reason: 'day_out_of_range' });
    await closeWith('Too late');
    expect(await screen.findByText("This day can't be closed any more.")).toBeTruthy();
    expect(screen.queryByText(/JazakAllahu khayran/)).toBeNull();
    const { store } = await openOffline(TEST_USER.id);
    expect(await store.isClosed(TEST_SPACE.id, day)).toBe(false);
    await waitFor(async () => expect(await store.refused()).toMatchObject([{ send: { entry: { gratitude: 'Too late' } } }]));
  });
});
