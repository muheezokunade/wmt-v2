import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as admin from '../../lib/adminMissed';
import * as files from '../../lib/files';
import { undoMissedKey } from '../../lib/undoMissed';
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
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const ITEMS: admin.QueueItem[] = [
  { ...base, id: 'i1', owner_id: 'm1', kind: 'reflection_note', due_at: '2027-03-10T08:00:00Z', status: 'submitted', submitted_at: '2027-03-10T08:40:00Z',
    file_id: 'f1', file: { duration_seconds: 312, mime: 'audio/webm' } },
  { ...base, id: 'i2', owner_id: 'm2', kind: 'buddy_note', min_seconds: 120, due_at: '2020-01-01T08:00:00Z', status: 'open', submitted_at: null,
    file_id: null, file: null, owner: { first_name: 'Zainab', time_zone: 'Africa/Lagos' } },
  { ...base, id: 'i3', owner_id: 'm3', kind: 'donation', min_seconds: null, amount_kobo: 500000, due_at: '2099-01-01T22:00:00Z', status: 'bailed_out',
    submitted_at: null, bailed_at: hoursAgo(20), file_id: null, file: null, owner: { first_name: 'Kareem', time_zone: 'Africa/Lagos' } },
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
    // Paid with coins is done, and says only that: 2 of the day's 3 are left.
    expect(screen.getByText(/^Missed Tue 9 Mar \(scored 52%\) · 2 of 3 left$/)).toBeTruthy();
    expect(screen.queryByText('Paid with coins')).toBeNull();
  });

  it('shows the tiles and each item where it stands', async () => {
    const user = userEvent.setup();
    open();
    expect(await screen.findByText('1 voice note · 0 buddy notes · 0 donations')).toBeTruthy();
    expect(screen.getByText('Zainab · contact them today')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'All 2' }));
    expect(screen.getByText('Buddy voice note from Zainab')).toBeTruthy();
    expect(screen.getByText('Late')).toBeTruthy();
    expect(screen.getByText('Late').className).toContain('chipWarn'); // N-123: not the green of On time
    expect(screen.getByText('Overdue')).toBeTruthy();
    expect(screen.queryByText(/paid with coins/i)).toBeNull(); // done: in the Cleared tab, and no tile counts it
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
    const said = await screen.findByText('Cleared. Nothing more is owed for Halimah’s missed day on Tue 9 Mar.');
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
    expect(await screen.findByRole('button', { name: 'All 1' })).toBeTruthy();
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
    await user.click(await screen.findByRole('button', { name: 'All 2' }));
    expect(screen.queryByRole('button', { name: /Buddy voice note from Zainab/ })).toBeNull();
    const page = () => document.querySelector('[data-open]');
    expect(page()).toBeNull();
    await user.click(screen.getByRole('button', { name: /Reflection voice note/ }));
    expect(page()).toBeTruthy();
    expect(screen.getByText(/Sent Wed 10 Mar, 9:40am/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Back to the list' }));
    await waitFor(() => expect(page()).toBeNull());
    expect(screen.getByRole('button', { name: 'All 2' }).getAttribute('aria-pressed')).toBe('true');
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

  describe('MISSED-TABS: what is done has tabs of its own', () => {
    const DONE = { ...base, submitted_at: null, file_id: null, file: null, due_at: '2020-01-01T08:00:00Z' };
    const named = (first_name: string) => ({ owner_id: first_name, member_id: first_name, owner: { first_name, time_zone: 'Africa/Lagos' }, member: { first_name } });
    const gift = { kind: 'donation' as const, min_seconds: null, amount_kobo: 500000 };
    const CONFIRMED: admin.QueueItem = { ...DONE, ...named('Aisha'), id: 'c', kind: 'reflection_note', status: 'confirmed', confirmed_at: hoursAgo(5) };
    const CLEARED: admin.QueueItem = { ...DONE, ...named('Bilal'), ...gift, id: 'v', status: 'void', cleared_at: hoursAgo(3) };
    const CLEARED_SENT: admin.QueueItem = { ...DONE, ...named('Maryam'), ...gift, id: 'vs', status: 'confirmed', confirmed_at: hoursAgo(4), cleared_at: hoursAgo(4) };
    // Put aside by the system.
    const ASIDE: admin.QueueItem[] = [
      { ...DONE, ...named('Asideone'), id: 's1', kind: 'reflection_note', status: 'void' },
      { ...DONE, ...named('Asidetwo'), ...gift, id: 's2', status: 'void', bailed_at: hoursAgo(2) },
      { ...DONE, ...named('Asidethree'), id: 's3', kind: 'reflection_note', status: 'void', confirmed_at: hoursAgo(2), submitted_at: hoursAgo(9) },
    ];
    const undoneRow = (first_name: string, reason: string | null) => ({ day: '2027-03-08', reason, followed: !reason, undone_at: hoursAgo(1), by: null, member: { id: first_name, first_name } });
    function show(items: admin.QueueItem[], undone: unknown[] | null = [], at = '/admin/missed-days') {
      const view = renderApp(at, { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
      view.queryClient.setQueryData(admin.queueKey(TEST_SPACE.id), { items, blocked3: [] });
      if (undone) view.queryClient.setQueryData(undoMissedKey(TEST_SPACE.id), { missed: [], undone });
      return view;
    }
    const tab = (name: string) => screen.findByRole('radio', { name });
    const rows = () => screen.getAllByRole('listitem').map((li) => li.textContent);

    it('opens on To do, and no number there counts what is done', async () => {
      show([...ITEMS, CONFIRMED, CLEARED, CLEARED_SENT]);
      expect((await tab('To do 2')).getAttribute('aria-checked')).toBe('true');
      expect(await tab('Confirmed 1')).toBeTruthy();
      expect(await tab('Cleared 3')).toBeTruthy();
      const filters = within(screen.getByRole('group', { name: 'Show' })).getAllByRole('button').map((b) => b.textContent);
      expect(filters).toEqual(['To confirm 1', 'Overdue 1', 'All 2', 'Voice notes 1', 'Buddy notes 1']); // no "Donations 0"
      expect(screen.queryByText('Aisha')).toBeNull();
    });

    it('lists each once, newest first, and says how it was cleared', async () => {
      const user = userEvent.setup();
      show([...ITEMS, CONFIRMED, CLEARED, CLEARED_SENT], [undoneRow('Zahra', 'The app was down that evening.')]);
      await user.click(await tab('Confirmed 1'));
      expect(rows()).toEqual([expect.stringMatching(/Aisha.*Reflection voice note.*missed Tue 9 Mar.*Confirmed \w{3} \d/)]);
      expect(screen.queryByRole('group', { name: 'Show' })).toBeNull();
      await user.click(await tab('Cleared 4'));
      expect(rows()).toEqual([
        expect.stringMatching(/Zahra.*Mon 8 Mar.*Day undone \w{3}/),
        expect.stringMatching(/Bilal.*Donation ₦5,000.*Cleared by an admin \w{3}/),
        expect.stringMatching(/Maryam.*Cleared by an admin \w{3}/),
        expect.stringMatching(/Halimah.*Paid with coins \w{3}/),
      ]);
      // Only to read.
      expect(within(screen.getAllByRole('listitem')[0]!.parentElement!).queryByRole('button')).toBeNull();
      expect(screen.queryByRole('region', { name: 'Item to confirm' })).toBeNull();
    });

    it('what the system put aside is never listed or counted', async () => {
      const user = userEvent.setup();
      show([...ITEMS, ...ASIDE, { ...ASIDE[0]!, id: 's4', ...named('Halimah'), member_id: 'm1' }], [undoneRow('Asidefour', null)]);
      for (const name of ['To do 2', 'Confirmed 0', 'Cleared 1']) {
        await user.click(await tab(name));
        expect(document.body.textContent).not.toMatch(/Aside/);
      }
      await user.click(await tab('To do 2'));
      await user.click(screen.getByRole('button', { name: 'All 2' }));
      expect(document.body.textContent).not.toMatch(/Aside/);
      // Nor in how much of a day is left: three of Halimah's are known (one paid with coins), never "of 4".
      expect(screen.getByText(/2 of 3 left$/)).toBeTruthy();
    });

    it('a Confirm takes it out of To do at once, with nothing read again, and the line stays', async () => {
      const user = userEvent.setup();
      const view = show(ITEMS);
      vi.spyOn(view.queryClient, 'invalidateQueries').mockResolvedValue();
      await user.click(await screen.findByRole('button', { name: 'Confirm' }));
      expect(await tab('To do 1')).toBeTruthy();
      expect(await tab('Confirmed 1')).toBeTruthy();
      expect(screen.getByRole('status').textContent).toBe("Confirmed Halimah's reflection voice note.");
      expect(screen.getByText('TO CONFIRM').parentElement?.textContent).toMatch(/^TO CONFIRM0/);
      // Admin home's number and who can't tick are asked for again.
      expect(vi.mocked(view.queryClient.invalidateQueries).mock.calls.map(([f]) => (f?.queryKey as string[])[0])).toEqual(['admin-missed', 'admin-counts', 'admin-members']);
    });

    it('a Clear does the same, sent or not', async () => {
      const user = userEvent.setup();
      const view = show(ITEMS);
      vi.spyOn(view.queryClient, 'invalidateQueries').mockResolvedValue();
      await user.click(await screen.findByRole('button', { name: 'Clear Tue 9 Mar for Halimah' }));
      await user.click(screen.getByRole('button', { name: 'Clear all 2' }));
      expect(await tab('To do 0')).toBeTruthy();
      expect(await tab('Confirmed 0')).toBeTruthy();
      expect(await tab('Cleared 3')).toBeTruthy();
      expect(screen.getByText('Cleared. Nothing more is owed for Halimah’s missed day on Tue 9 Mar.')).toBeTruthy();
      expect(screen.getByText('Nothing to do. Every missed day is dealt with.')).toBeTruthy();
    });

    it('To confirm is Admin home’s number: never the admin’s own, which stays under All', async () => {
      const user = userEvent.setup();
      show([{ ...ITEMS[0]!, id: 'own', owner_id: TEST_USER.id, member_id: TEST_USER.id }, ITEMS[1]!]);
      expect(await screen.findByRole('button', { name: 'To confirm 0' })).toBeTruthy();
      expect(screen.getByText('TO CONFIRM').parentElement?.textContent).toMatch(/^TO CONFIRM0/);
      await user.click(screen.getByRole('button', { name: 'To confirm 0' }));
      expect(screen.getByText('Nothing to confirm.')).toBeTruthy(); // not "every missed day is dealt with": the buddy's is owed
    });

    it('goes back to what is left when the chosen filter runs out', async () => {
      const user = userEvent.setup();
      const view = show([...ITEMS, { ...ITEMS[2]!, id: 'd', status: 'open', bailed_at: null }]);
      await user.click(await screen.findByRole('button', { name: 'Donations 1' }));
      await act(async () => { view.queryClient.setQueryData(admin.queueKey(TEST_SPACE.id), { items: ITEMS, blocked3: [] }); });
      expect((await screen.findByRole('button', { name: 'To confirm 1' })).getAttribute('aria-pressed')).toBe('true');
      expect(screen.queryByRole('button', { name: /^Donations/ })).toBeNull();
    });

    it('Back brings the same tab, and opened afresh it starts on To do', async () => {
      const user = userEvent.setup();
      const view = show([...ITEMS, CONFIRMED]);
      await user.click(await tab('Confirmed 1'));
      await user.click(screen.getByRole('link', { name: /Undo a missed day/ }));
      expect(await screen.findByRole('heading', { name: 'Undo a missed day' })).toBeTruthy();
      await act(async () => { await view.router.navigate(-1); });
      expect((await tab('Confirmed 1')).getAttribute('aria-checked')).toBe('true');
      await act(async () => { await view.router.navigate('/you'); });
      await act(async () => { await view.router.navigate('/admin/missed-days'); });
      expect((await tab('To do 2')).getAttribute('aria-checked')).toBe('true');
    });

    it('gives Cleared no number until the days undone are read', async () => {
      show([CLEARED], null);
      expect(await tab('Cleared')).toBeTruthy();
    });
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
