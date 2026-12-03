import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as inbox from '../../lib/inbox';
import { renderApp, TEST_USER } from '../../test/renderApp';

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

  it('opening a row marks it read and goes where it points', async () => {
    const user = userEvent.setup();
    const { router } = open();
    await user.click(await screen.findByRole('button', { name: /Your actions lock in 1 hour/ }));
    expect(inbox.markRead).toHaveBeenCalledWith(['a']);
    await waitFor(() => expect(router.state.location.pathname).toBe('/today'));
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

