import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as inbox from '../../lib/inbox';
import { missItemsKey, type MissItem } from '../../lib/missed';
import { SlowRead } from '../../lib/slowReads';
import { sleptOffKey } from '../../lib/sleptOff';
import { renderApp, TEST_SPACE, TEST_USER } from '../../test/renderApp';

vi.mock('../../lib/inbox', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/inbox')>();
  return { ...real, markRead: vi.fn().mockResolvedValue(undefined) };
});
afterEach(() => vi.clearAllMocks());

const NOW = Date.parse('2027-03-10T12:00:00Z');
const at = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const item = (id: string, title: string, h: number, read = false, kind: inbox.InboxItem['kind'] = 'nudge'): inbox.InboxItem => ({
  id, kind, title, body: title, url: '/today', read_at: read ? at(0) : null, send_after: at(h),
});
const ITEMS = [
  item('a', 'Your actions lock in 1 hour.', 1),
  item('b', 'Your plan for today.', 4, true, 'morning'),
  item('c', "You're at 40% today.", 22),
  item('d', "You're at 40% today.", 23),
  item('e', 'Welcome to WMT.', 72, true, 'system'),
];

describe('grouping (G-20)', () => {
  it('splits Today, Yesterday and Earlier, and collapses the same reminder on the same day', () => {
    const g = inbox.groupInbox(ITEMS, NOW, 'UTC');
    expect(g.today.map((r) => r.title)).toEqual(['Your actions lock in 1 hour.', 'Your plan for today.']);
    expect(g.yesterday).toHaveLength(1);
    expect(g.yesterday[0]).toMatchObject({ count: 2, ids: ['c', 'd'], unread: true });
    expect(g.earlier.map((r) => r.title)).toEqual(['Welcome to WMT.']);
  });
});

describe('Notifications screen (G-20)', () => {
  function open() {
    const view = renderApp('/notifications');
    view.queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), []);
    // Real clock, local days: today a minute ago, yesterday at noon, three days ago at noon.
    const noon = (daysAgo: number) => {
      const d = new Date();
      d.setDate(d.getDate() - daysAgo);
      d.setHours(12, 0, 0, 0);
      return d.toISOString();
    };
    const when: Record<string, string> = { a: new Date(Date.now() - 60_000).toISOString(), b: new Date(Date.now() - 120_000).toISOString(), c: noon(1), d: noon(1), e: noon(3) };
    view.queryClient.setQueryData(inbox.inboxKey(TEST_USER.id), ITEMS.map((i) => ({ ...i, send_after: when[i.id]! })));
    return view;
  }

  it('shows the groups, the digest and unread dots; Mark all read marks everything', async () => {
    const user = userEvent.setup();
    open();
    expect(await screen.findByRole('heading', { name: 'Notifications' })).toBeTruthy();
    expect(screen.getByText('Your actions lock in 1 hour.')).toBeTruthy();
    expect(screen.getByText('Daily digest')).toBeTruthy();
    expect(screen.queryByText(/You're at 40% today/)).toBeNull(); // inside the digest until opened
    await user.click(screen.getByRole('button', { name: /Daily digest/ }));
    expect(screen.getByText(/You're at 40% today\. · 2 times/)).toBeTruthy();
    expect(screen.getAllByLabelText('Unread').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Mark all read' }));
    await waitFor(() => expect(inbox.markRead).toHaveBeenCalledWith());
  });

  it('Mark all read says so when it fails, and the line goes once it works', async () => {
    const user = userEvent.setup();
    open();
    vi.mocked(inbox.markRead).mockRejectedValueOnce(new Error('Failed to fetch'));
    await user.click(await screen.findByRole('button', { name: 'Mark all read' }));
    expect((await screen.findByRole('alert')).textContent).toBe("Couldn't mark them read. Check your connection and try again.");
    expect(screen.getAllByLabelText('Unread').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Mark all read' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('Mark all read shows at once on a slow line, is sent once, and leaves the focus on the page', async () => {
    const user = userEvent.setup();
    open();
    vi.mocked(inbox.markRead).mockImplementationOnce(() => new Promise(() => undefined)); // no answer yet
    (await screen.findByRole('button', { name: 'Mark all read' })).focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByLabelText('Unread')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Mark all read' })).toBeNull();
    await user.keyboard('{Enter}');
    expect(inbox.markRead).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Notifications' }));
  });

  it('says it is loading, and keeps the note at the foot back until the list is there', async () => {
    const { queryClient } = renderApp('/notifications');
    queryClient.setQueryData(inbox.inboxKey(TEST_USER.id), ITEMS); // the list is in; what a missed day needs isn't yet
    expect(await screen.findByText('Loading your notifications')).toBeTruthy();
    expect(screen.queryByText(/^At night, most/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mark all read' })).toBeNull(); // nothing to read yet
    act(() => { queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), []); });
    expect(await screen.findByRole('button', { name: 'Mark all read' })).toBeTruthy();
    expect(await screen.findByText(/^At night, most/)).toBeTruthy();
    expect(screen.queryByText('Loading your notifications')).toBeNull();
  });

  it('N-22, N-11, P-10: a row says more on a second line, the missed-day reminder is a voice note, unread is semibold', async () => {
    const user = userEvent.setup();
    const view = open();
    const due = { id: 'f', kind: 'deadline' as const, title: 'Your reflection is due', body: '5 minutes on yesterday. Due 9am.', url: '/today/item/i1', read_at: null, send_after: new Date(Date.now() - 30_000).toISOString() };
    view.queryClient.setQueryData(inbox.inboxKey(TEST_USER.id), [due, ...(view.queryClient.getQueryData(inbox.inboxKey(TEST_USER.id)) as inbox.InboxItem[])]);
    const row = await screen.findByRole('button', { name: /Your missed-day voice note is due/ });
    expect(row.textContent).toContain('5 minutes on yesterday. Due 9am.');
    expect(row.querySelector('svg:last-child')).not.toBeNull();
    expect(screen.queryByText('Your reflection is due')).toBeNull();
    expect(within(row).getByText('Your missed-day voice note is due').className).toMatch(/unreadTitle/);
    // The digest has a time, like every other row.
    const digest = screen.getByRole('button', { name: /Daily digest/ });
    expect(digest.textContent).toMatch(/\d{1,2}:\d{2}(am|pm)/);
    // No "Change" that leads nowhere, and no times: a group's owner can change the hours.
    expect(screen.queryByRole('link', { name: 'Change' })).toBeNull();
    expect(screen.getByText('At night, most notifications wait until morning. Urgent ones, like deadlines, still come.')).toBeTruthy();
    await user.click(digest);
  });

  it('opening a row marks it read and goes where it points', async () => {
    const user = userEvent.setup();
    const { router } = open();
    await user.click(await screen.findByRole('button', { name: /Your actions lock in 1 hour/ }));
    expect(inbox.markRead).toHaveBeenCalledWith(['a']);
    await waitFor(() => expect(router.state.location.pathname).toBe('/today'));
  });
});

// The missed day is yesterday in Lagos, whatever today is. A fixed date only read as "yesterday" while missedWhen called
// every later day "yesterday"; with DAY-ONE's "today" (c9-day-one-laptop) a date still to come reads "today" (c4-launch join).
function lagosYesterday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(Date.now() - 86_400_000);
}

describe('what a missed day still asks for (B-02)', () => {
  const owed: MissItem = {
    id: 'm1', space_id: TEST_SPACE.id, owner_id: TEST_USER.id, member_id: TEST_USER.id, day: lagosYesterday(), kind: 'reflection_note',
    due_at: new Date(Date.now() + 3_600_000).toISOString(), min_seconds: 120, amount_kobo: null, status: 'open', note: null, submitted_at: null, member: null,
  };
  function open(path: string, items: MissItem[], unread = 0) {
    const view = renderApp(path);
    view.queryClient.setQueryData(inbox.inboxKey(TEST_USER.id), []);
    view.queryClient.setQueryData(inbox.unreadKey(TEST_USER.id), unread);
    view.queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), items);
    view.queryClient.setQueryData(sleptOffKey(TEST_SPACE.id), { enabled: true, month: '2027-03-01', available: true, used: null });
    return view;
  }

  it('says what is owed and by when, with the way to do it and "I slept off"', async () => {
    open('/notifications', [owed]);
    const todo = await screen.findByRole('region', { name: 'To do' });
    expect(todo.textContent).toMatch(/You missed yesterday\. Record your voice note by \d{1,2}:\d{2}(am|pm)/);
    expect(screen.getByRole('link', { name: 'Record voice note' }).getAttribute('href')).toBe('/today/item/m1');
    expect(screen.getByRole('button', { name: 'I slept off' })).toBeTruthy();
    expect(screen.queryByText(/Nothing yet/)).toBeNull();
  });

  it('stays where it is while the list below it is still loading', async () => {
    const { queryClient } = renderApp('/notifications');
    queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), [owed]);
    const todo = await screen.findByRole('region', { name: 'To do' });
    const loading = screen.getByText('Loading your notifications');
    expect(todo.compareDocumentPosition(loading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('leaves "I slept off" out for a day it can’t reopen', async () => {
    const view = open('/notifications', [owed]);
    view.queryClient.setQueryData(sleptOffKey(TEST_SPACE.id), { enabled: true, month: '2027-03-01', available: true, used: null, refused: [owed.day] });
    expect(await screen.findByRole('link', { name: 'Record voice note' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'I slept off' })).toBeNull();
  });

  it('shows each thing owed, and nothing once it is done', async () => {
    const view = open('/notifications', [owed, { ...owed, id: 'm2', kind: 'donation', amount_kobo: 500_000 }]);
    expect(await screen.findByRole('link', { name: 'Upload proof' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'I slept off' })).toHaveLength(1);
    act(() => { view.queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), []); });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'To do' })).toBeNull());
    expect(screen.getByText(/Nothing yet/)).toBeTruthy();
  });

  it('"Try again" lets go of a check that hangs, and asks afresh', async () => {
    const view = open('/notifications', []);
    await screen.findByText(/Nothing yet/);
    const key = missItemsKey(TEST_SPACE.id, TEST_USER.id);
    const read = view.queryClient.getQueryCache().find({ queryKey: key })!;
    const cancel = vi.spyOn(read, 'cancel');
    act(() => { view.queryClient.setQueryData(inbox.inboxKey(TEST_USER.id), ITEMS); });
    act(() => { read.setState({ data: undefined, status: 'error', error: new SlowRead(), fetchStatus: 'fetching' }); });
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(cancel).toHaveBeenCalled());
    // What was on the screen stays while it asks: the list, the card and the button under the finger.
    act(() => { read.setState({ data: undefined, status: 'pending', error: null, fetchStatus: 'fetching', fetchFailureCount: 0 }); });
    expect(screen.queryByText('Loading your notifications')).toBeNull();
    expect(screen.getByText('Welcome to WMT.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('the bell counts it even when every notification is read, and never twice', async () => {
    const view = open('/you', [owed]);
    expect((await screen.findAllByRole('link', { name: 'Notifications, 1 new' })).length).toBeGreaterThan(0);
    act(() => { view.queryClient.setQueryData(inbox.unreadKey(TEST_USER.id), 1); });
    expect(screen.getAllByRole('link', { name: 'Notifications, 1 new' }).length).toBeGreaterThan(0);
  });

  it('the bell only reads what is owed, and leaves how to load it in place for Today', async () => {
    const view = open('/you', [owed]);
    await screen.findAllByRole('link', { name: 'Notifications, 1 new' });
    const read = view.queryClient.getQueryCache().find({ queryKey: missItemsKey(TEST_SPACE.id, TEST_USER.id) });
    expect(typeof read?.options.queryFn).toBe('function');
  });
});

describe('badges (G-20 review)', () => {
  it('show what kind of item it is, not letters from the text', () => {
    expect(inbox.badgeFor('last_call', 'Your actions lock in 1 hour.')).toBe('clock');
    expect(inbox.badgeFor('morning', 'Your day is ready')).toBe('sun');
    expect(inbox.badgeFor('deadline', 'Voice note due soon')).toBe('mic');
    expect(inbox.badgeFor('deadline', 'Donation proof due soon')).toBe('receipt');
    expect(inbox.badgeFor('system', 'Amina is checking on you')).toBe('people');
    expect(inbox.badgeFor('nudge', "You're at 40% today")).toBe('target');
  });
});

