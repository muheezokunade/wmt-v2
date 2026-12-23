import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as admin from '../../lib/adminMissed';
import * as files from '../../lib/files';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/adminMissed', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/adminMissed')>();
  return { ...real, reviewItem: vi.fn().mockResolvedValue(undefined), clearMissedDay: vi.fn().mockResolvedValue({ cleared: 2, kept_own: 0 }) };
});
vi.mock('../../lib/files', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/files')>();
  return { ...real, fileLink: vi.fn().mockResolvedValue('https://files.example.test/note.webm') };
});
afterEach(() => vi.clearAllMocks());

const base = {
  member_id: 'm1', day: '2027-03-09', min_seconds: 300, amount_kobo: null, note: null, bailed_at: null, confirmed_at: null,
  owner: { first_name: 'Halimah', time_zone: 'Africa/Lagos' }, member: { first_name: 'Halimah' }, pct: 52,
};
const ITEMS: admin.QueueItem[] = [
  { ...base, id: 'i1', owner_id: 'm1', kind: 'reflection_note', due_at: '2027-03-10T08:00:00Z', status: 'submitted', submitted_at: '2027-03-10T08:40:00Z',
    file_id: 'f1', file: { duration_seconds: 312, mime: 'audio/webm' } },
  { ...base, id: 'i2', owner_id: 'm2', kind: 'buddy_note', min_seconds: 120, due_at: '2020-01-01T08:00:00Z', status: 'open', submitted_at: null,
    file_id: null, file: null, owner: { first_name: 'Zainab', time_zone: 'Africa/Lagos' } },
  { ...base, id: 'i3', owner_id: 'm3', kind: 'donation', min_seconds: null, amount_kobo: 500000, due_at: '2099-01-01T22:00:00Z', status: 'bailed_out',
    submitted_at: null, bailed_at: '2027-03-10T10:00:00Z', file_id: null, file: null, owner: { first_name: 'Kareem', time_zone: 'Africa/Lagos' } },
];

function open(role: 'admin' | 'member' = 'admin') {
  const view = renderApp('/admin/missed-days', { spaces: [{ ...TEST_SPACE, role }] });
  view.queryClient.setQueryData(admin.queueKey(TEST_SPACE.id), { items: ITEMS, blocked3: [{ user_id: 'm2', first_name: 'Zainab' }] });
  return view;
}

describe('Admin missed-day queue (A-01)', () => {
  it('is for owners and admins', async () => {
    open('member');
    expect(await screen.findByText('Only the group owner and admins can confirm missed-day items.')).toBeTruthy();
  });

  it('opens on To confirm, grouped by member and missed day', async () => {
    open();
    const toConfirm = await screen.findByRole('button', { name: 'To confirm 1' });
    expect(toConfirm.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('region', { name: 'Halimah, missed Tue 9 Mar' })).toBeTruthy();
    expect(screen.getByText('Missed Tue 9 Mar (scored 52%) · 1 item')).toBeTruthy();
    expect(screen.queryByText('Paid with coins')).toBeNull();
  });

  it('shows the tiles and each item where it stands', async () => {
    const user = userEvent.setup();
    open();
    expect(await screen.findByText('1 voice note · 0 buddy notes · 0 donations')).toBeTruthy();
    expect(screen.getByText('Zainab · contact them today')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'All 3' }));
    expect(screen.getByText('Missed Tue 9 Mar (scored 52%) · 3 items')).toBeTruthy();
    expect(screen.getByText('Buddy voice note from Zainab')).toBeTruthy();
    expect(screen.getByText('Late')).toBeTruthy();
    expect(screen.getByText('Late').className).toContain('chipWarn'); // N-123: not the green of On time
    expect(screen.getByText('Overdue')).toBeTruthy();
    expect(screen.getByText('PAID WITH COINS THIS WEEK').parentElement?.textContent).toBe('PAID WITH COINS THIS WEEK11 donation');
    expect(screen.getByText('Paid with coins')).toBeTruthy();
    expect(screen.getByText('5:12 recorded').parentElement?.textContent).toContain('sent Wed 10 Mar, 9:40am');
  });

  it('N-118: the deadline is on the member’s own clock and day, and says whose', async () => {
    const view = open();
    expect(await screen.findByText(/^Due Wed 10 Mar, 9:00am, Lagos timeSent Wed 10 Mar, 9:40am/)).toBeTruthy();
    // 3am in London on the 10th is still the evening of the 9th in New York.
    view.queryClient.setQueryData(admin.queueKey(TEST_SPACE.id), { items: [{ ...ITEMS[0]!, due_at: '2027-03-10T03:00:00Z', owner: { first_name: 'Halimah', time_zone: 'America/New_York' } }], blocked3: [] });
    expect(await screen.findByText(/^Due Tue 9 Mar, 10:00pm, New York time/)).toBeTruthy();
    expect(screen.queryByText(/America\//)).toBeNull();
  });

  it('plays the note and confirms it, or asks again with a note', async () => {
    const user = userEvent.setup();
    open();
    expect(await screen.findByRole('button', { name: 'Play the voice note' })).toBeTruthy();
    const ask = screen.getByRole('button', { name: 'Ask again' }) as HTMLButtonElement;
    expect(ask.disabled).toBe(true);
    await user.type(screen.getByLabelText(/Note to Halimah/), 'We could not hear the second half.');
    await user.click(ask);
    await waitFor(() => expect(admin.reviewItem).toHaveBeenCalledWith('i1', false, 'We could not hear the second half.'));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(admin.reviewItem).toHaveBeenCalledWith('i1', true, undefined));
  });

  it('D-05c: a note sent on WhatsApp has no player, says where to look, and is confirmed the same way', async () => {
    const user = userEvent.setup();
    const view = renderApp('/admin/missed-days', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    const sent = { ...ITEMS[0]!, id: 'w1', file_id: null, file: null, submitted_via: 'whatsapp' as const };
    view.queryClient.setQueryData(admin.queueKey(TEST_SPACE.id), { items: [sent], blocked3: [] });
    expect((await screen.findAllByText(/Sent on WhatsApp: check the group/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Play the voice note' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(admin.reviewItem).toHaveBeenCalledWith('w1', true, undefined));
  });

  it('CLEAR-OWED: clears a whole missed day, sent or not, without the member doing anything', async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'Clear Tue 9 Mar for Halimah' }));
    const sheet = await screen.findByRole('dialog', { name: 'Clear Tue 9 Mar for Halimah?' });
    // The buddy's note nobody has sent is in it although the list shows only what waits for Confirm; paid with coins isn't.
    expect(sheet.textContent).toContain('Halimah’s voice noteSent, so it’s confirmed');
    expect(sheet.textContent).toContain('The buddy voice note from ZainabOverdue');
    expect(within(sheet).getAllByRole('checkbox').map((c) => (c as HTMLInputElement).checked), 'all ticked, so clearing the lot is two taps').toEqual([true, true]);
    expect(sheet.textContent).not.toContain('donation');
    expect(admin.clearMissedDay).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Clear all 2' }));
    await waitFor(() => expect(admin.clearMissedDay).toHaveBeenCalledWith(TEST_SPACE.id, 'm1', '2027-03-09', undefined));
    const said = await screen.findByText("Cleared. Nothing more is owed for Halimah's missed day on Tue 9 Mar.");
    await waitFor(() => expect(document.activeElement, 'not back on the button far down the list').toBe(said));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('CLEAR-OWED: says why when it is refused, and changes nothing on Not now', async () => {
    const user = userEvent.setup();
    vi.mocked(admin.clearMissedDay).mockRejectedValueOnce(new Error('nothing_owed'));
    open();
    await user.click(await screen.findByRole('button', { name: 'Clear Tue 9 Mar for Halimah' }));
    await user.click(screen.getByRole('button', { name: 'Clear all 2' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Nothing is owed for that day any more. Close this and look again.');
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  describe('CLEAR-SOME: only what the admin leaves ticked', () => {
    const DAY = { ...base, status: 'open' as const, submitted_at: null, file_id: null, file: null };
    const NOTE: admin.QueueItem = { ...DAY, id: 'n', owner_id: 'm1', kind: 'reflection_note', due_at: '2020-01-01T08:00:00Z' };
    const BUDDY: admin.QueueItem = { ...DAY, id: 'b', owner_id: 'm2', kind: 'buddy_note', due_at: '2020-01-01T08:00:00Z', owner: { first_name: 'Zainab', time_zone: 'Africa/Lagos' } };
    const GIFT: admin.QueueItem = { ...DAY, id: 'g', owner_id: 'm1', kind: 'donation', min_seconds: null, amount_kobo: 500000, due_at: '2099-01-02T22:00:00Z' };
    async function sheet(items: admin.QueueItem[]) {
      const user = userEvent.setup();
      const view = renderApp('/admin/missed-days', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
      view.queryClient.setQueryData(admin.queueKey(TEST_SPACE.id), { items, blocked3: [] });
      await user.click(await screen.findByRole('button', { name: /^All / }));
      await user.click(await screen.findByRole('button', { name: 'Clear Tue 9 Mar for Halimah' }));
      const dialog = await screen.findByRole('dialog', { name: 'Clear Tue 9 Mar for Halimah?' });
      return { user, dialog, box: (name: RegExp) => within(dialog).getByRole('checkbox', { name }), says: () => within(dialog).getByRole('status').textContent };
    }

    it('sends only the ticked ones, and the button and the line under it follow the boxes', async () => {
      const { user, box, says } = await sheet([NOTE, BUDDY, GIFT]);
      expect(screen.getByRole('button', { name: 'Clear all 3' })).toBeTruthy();
      expect(says()).toMatch(/^Nobody has to send anything for that day/);
      await user.click(box(/donation/));
      expect(screen.getByRole('button', { name: 'Clear 2 of 3' })).toBeTruthy();
      expect(says()).toBe('Still owed: Halimah’s ₦5,000 donation, by Fri 2 Jan, 11:00pm. It pauses ticking only if late.');
      await user.click(box(/buddy voice note/));
      await user.click(screen.getByRole('button', { name: 'Clear 1 of 3' }));
      await waitFor(() => expect(admin.clearMissedDay).toHaveBeenCalledWith(TEST_SPACE.id, 'm1', '2027-03-09', ['n']));
      expect(await screen.findByText('Cleared for Tue 9 Mar: Halimah’s voice note. Still owed: the buddy voice note from Zainab and Halimah’s ₦5,000 donation, by Fri 2 Jan, 11:00pm. Ticking stays paused for Zainab until that’s done.')).toBeTruthy();
    });

    it('says whose ticking stays paused by what is left', async () => {
      const { user, box, says } = await sheet([NOTE, BUDDY, GIFT]);
      await user.click(box(/^Halimah’s voice note/));
      await user.click(box(/buddy voice note/));
      expect(says()).toBe('Still owed: Halimah’s voice note and the buddy voice note from Zainab. Ticking stays paused for Halimah and Zainab until those are done.');
    });

    it('is off with none ticked, and ticking one again brings it back', async () => {
      const { user, box, says } = await sheet([NOTE, GIFT]);
      await user.click(box(/voice note/));
      await user.click(box(/donation/));
      expect((screen.getByRole('button', { name: 'Clear 0 of 2' }) as HTMLButtonElement).disabled).toBe(true);
      expect(says()).toBe('Tick what to clear.');
      await user.click(box(/donation/));
      expect((screen.getByRole('button', { name: 'Clear 1 of 2' }) as HTMLButtonElement).disabled).toBe(false);
      expect(admin.clearMissedDay).not.toHaveBeenCalled();
    });

    it('a sent note left unticked is still to confirm, not owed', async () => {
      const { user, box, says } = await sheet([{ ...NOTE, status: 'submitted', submitted_at: '2027-03-10T08:40:00Z' }, GIFT]);
      await user.click(box(/voice note/));
      expect(says()).toBe('Still to confirm: Halimah’s voice note.');
    });

    it('never says nobody owes anything while the admin’s own part is left', async () => {
      const { user, dialog, says } = await sheet([NOTE, { ...BUDDY, owner_id: TEST_USER.id }]);
      expect(within(dialog).getAllByRole('checkbox')).toHaveLength(1);
      expect(says()).toBe('Still owed: your own buddy voice note. Ticking stays paused for you until that’s done.');
      await user.click(screen.getByRole('button', { name: 'Clear it' }));
      expect(await screen.findByText(/^Cleared for Tue 9 Mar: Halimah’s voice note\. Still owed: your own buddy voice note\./)).toBeTruthy();
    });

    it('says so when the day has changed since the sheet opened, and keeps the choice', async () => {
      vi.mocked(admin.clearMissedDay).mockRejectedValueOnce(new Error('wrong_items'));
      const { user, box } = await sheet([NOTE, GIFT]);
      await user.click(box(/donation/));
      await user.click(screen.getByRole('button', { name: 'Clear 1 of 2' }));
      expect((await screen.findByRole('alert')).textContent).toBe('That day has changed. Close this and look again.');
      expect((box(/donation/) as HTMLInputElement).checked).toBe(false);
    });
  });

  it('CLEAR-OWED: no Clear on what an admin owes themself, or on a day with nothing left', async () => {
    const view = renderApp('/admin/missed-days', { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    view.queryClient.setQueryData(admin.queueKey(TEST_SPACE.id), {
      items: [{ ...ITEMS[0], owner_id: TEST_USER.id, member_id: TEST_USER.id }, { ...ITEMS[2], member_id: 'm4' }], blocked3: [],
    });
    expect(await screen.findByRole('button', { name: 'All 2' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Clear / })).toBeNull();
  });

  it('QA-1i: an admin\'s own item shows a clear line and no Confirm or Ask again', async () => {
    const view = renderApp('/admin/missed-days', { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    view.queryClient.setQueryData(admin.queueKey(TEST_SPACE.id), {
      items: [{ ...ITEMS[0], owner_id: TEST_USER.id, member_id: TEST_USER.id, submitted_via: 'whatsapp', file_id: null, file: null }],
      blocked3: [],
    });
    expect(await screen.findByText(/Another admin confirms your own voice notes/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ask again' })).toBeNull();
    expect(screen.queryByText('Something went wrong. Please try again.')).toBeNull();
  });

  it('QA-1i: a refusal says why, not "Something went wrong"', async () => {
    const user = userEvent.setup();
    vi.mocked(admin.reviewItem).mockRejectedValueOnce(new Error('not_allowed'));
    open();
    await user.click(await screen.findByRole('button', { name: 'Confirm' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Another admin confirms it/);
    expect(admin.reviewErrorMessage(new Error('not_submitted'))).toBe('That item has changed. Refresh and look again.');
    expect(admin.reviewErrorMessage(new Error('not_allowed'))).toMatch(/it’s yours, or you’re no longer an admin here/);
    expect(admin.reviewErrorMessage(new TypeError('Failed to fetch'))).toBe('No connection. Check your internet and try again.');
    expect(admin.reviewErrorMessage(new Error('something else'))).toBe('Something went wrong. Please try again.');
    expect(admin.isOwnItem({ owner_id: 'u1' }, 'u1')).toBe(true);
    expect(admin.isOwnItem({ owner_id: 'u1' }, null)).toBe(false);
  });

  it('M-64: a sent item opens as its own page, with a way back; the rest are not buttons', async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'All 3' }));
    expect(screen.queryByRole('button', { name: /Buddy voice note from Zainab/ })).toBeNull();
    const page = () => document.querySelector('[data-open]');
    expect(page()).toBeNull();
    await user.click(screen.getByRole('button', { name: /Reflection voice note/ }));
    expect(page()).toBeTruthy();
    expect(screen.getByText(/Sent Wed 10 Mar, 9:40am/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Back to the list' }));
    await waitFor(() => expect(page()).toBeNull());
    expect(screen.getByRole('button', { name: 'All 3' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('M-64: a proof that will not load says so, and Try again asks for it again', async () => {
    const user = userEvent.setup();
    vi.mocked(files.fileLink).mockRejectedValueOnce(new Error('Failed to fetch'));
    const view = renderApp('/admin/missed-days', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    const proof = { ...ITEMS[2]!, id: 'd1', status: 'submitted' as const, bailed_at: null, submitted_at: '2027-03-10T08:40:00Z', file_id: 'f9', file: { duration_seconds: null, mime: 'image/jpeg' } };
    view.queryClient.setQueryData(admin.queueKey(TEST_SPACE.id), { items: [proof], blocked3: [] });
    expect((await screen.findByRole('alert')).textContent).toContain('The proof couldn’t load.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('img', { name: 'The donation proof' })).toBeTruthy();
    expect(screen.getByText('Tap to enlarge')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a deleted voice note says so, instead of loading for ever', async () => {
    const view = renderApp('/admin/missed-days', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(admin.queueKey(TEST_SPACE.id), { items: [{ ...ITEMS[0]!, file_id: null, file: null }], blocked3: [] });
    expect(await screen.findByText(/The voice note was deleted/)).toBeTruthy();
  });

  it('pages the groups, 20 at a time', async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 25 }, (_, n) => ({ ...ITEMS[1]!, id: `o${n}`, member_id: `x${n}`, owner_id: `x${n}` }));
    const view = renderApp('/admin/missed-days', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(admin.queueKey(TEST_SPACE.id), { items: many, blocked3: [] });
    expect(await screen.findAllByRole('region', { name: /missed Tue 9 Mar/ })).toHaveLength(20);
    await user.click(screen.getByRole('button', { name: 'Show 5 more of 5' }));
    expect(screen.getAllByRole('region', { name: /missed Tue 9 Mar/ })).toHaveLength(25);
  });

  it('puts the most urgent group first and says a shared name once', () => {
    const now = Date.parse('2027-03-10T09:00:00Z');
    const groups = admin.groupQueue([ITEMS[2]!, ITEMS[1]!, { ...ITEMS[0]!, member_id: 'm9', member: { first_name: 'Bilal' } }], now);
    expect(groups.map((g) => [g.name, g.items.length])).toEqual([['Bilal', 1], ['Halimah', 2]]);
    expect(groups[1]!.items.map((i) => i.id)).toEqual(['i2', 'i3']); // overdue before bailed out
    expect(admin.namesOnce(['Quinn', 'Aisha', 'Quinn', null])).toBe('Quinn ×2, Aisha, A member');
  });

  it('knows where an item stands', () => {
    const now = Date.parse('2027-03-10T09:00:00Z');
    expect(admin.itemState({ status: 'open', due_at: '2027-03-10T08:00:00Z', submitted_at: null }, now)).toBe('overdue');
    expect(admin.itemState({ status: 'open', due_at: '2027-03-10T10:00:00Z', submitted_at: null }, now)).toBe('due');
    expect(admin.itemState({ status: 'submitted', due_at: '2027-03-10T08:00:00Z', submitted_at: '2027-03-10T07:00:00Z' }, now)).toBe('to_confirm');
  });
});
