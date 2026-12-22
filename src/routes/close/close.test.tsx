import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as journal from '../../lib/journal';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/files', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/files')>();
  return { ...real, fileLink: vi.fn(async (id: string) => `https://files.example.test/${id}`) };
});
vi.mock('../../lib/journal', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/journal')>();
  return { ...real, flushEntries: vi.fn() };
});
beforeEach(() => window.localStorage.clear());
afterEach(() => vi.clearAllMocks());

const DAY: MyDay = {
  day: '2027-03-10', now: '2027-03-10T20:40:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [
    { id: 't1', title: 'Fajr', anchor: 'at_time', at_time: '05:24', must: true, goal_id: 'g', pillar: 'faith', done: true },
    { id: 't2', title: 'Walk', anchor: 'evening', at_time: null, must: false, goal_id: 'g', pillar: 'health', done: false },
  ],
  result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 },
  family: {
    id: 'f', name: 'Ihsan',
    members: [
      { user_id: TEST_USER.id, first_name: 'Amina', me: true, buddy: false, pct: 50 },
      { user_id: 'u2', first_name: 'Halimah', me: false, buddy: true, pct: 100 },
    ],
  },
  has_goals: true, plan_month: null,
};

function open() {
  const view = renderApp('/today/close');
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), DAY);
  view.queryClient.setQueryData(['tomorrow-actions', TEST_SPACE.id], [
    { title: 'Fajr', anchor: 'at_time', at_time: '05:24:00', must: true },
    { title: 'Walk 6,000 steps', anchor: 'any_time', at_time: null, must: false },
  ]);
  view.queryClient.setQueryData(['has-mentor', TEST_SPACE.id, TEST_USER.id], false);
  view.queryClient.setQueryData(['gratitude-streak', TEST_SPACE.id, TEST_USER.id], 4);
  view.queryClient.setQueryData(journal.pastEntriesKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'), PAST);
  return view;
}

const PAST: journal.PastEntry[] = [
  { id: 'e2', day: '2027-03-09', mood: 4, gratitude: 'Rain', reflection: null, voice_file_id: 'v1', prompt: 'Where did my time go today?',
    share_with: ['buddy'], voice: { duration_seconds: 42 } },
  { id: 'e1', day: '2027-03-08', mood: 2, gratitude: 'Sleep', reflection: 'A hard day, but I prayed.', voice_file_id: null, prompt: null,
    share_with: [], voice: null, image_file_ids: ['img-a', 'img-b'] },
];

describe('UX-TODAY: Close your day (N-21, N-29, P-06, Dec-35)', () => {
  it('says the day plainly, offers Record or Write as tabs, a placeholder, "my" on sharing, and What\'s this? on each part', async () => {
    const user = userEvent.setup();
    const view = open();
    view.queryClient.setQueryData(['has-mentor', TEST_SPACE.id, TEST_USER.id], true);
    expect(await screen.findByText('1 of 2 done · locks 11:00pm')).toBeTruthy();
    const hero = screen.getByRole('region', { name: 'Today so far' });
    expect(hero.textContent).toMatch(/^TODAY\d/); // no clock time in capitals
    const how = screen.getByRole('radiogroup', { name: 'How to reflect' });
    expect(within(how).getAllByRole('radio').map((r) => [r.textContent, r.getAttribute('aria-checked')])).toEqual([['Record 60 seconds', 'false'], ['Write it', 'true']]);
    await user.click(within(how).getByRole('radio', { name: 'Record 60 seconds' }));
    expect(within(how).getByRole('radio', { name: 'Record 60 seconds' }).getAttribute('aria-checked')).toBe('true');
    await user.click(within(how).getByRole('radio', { name: 'Write it' }));
    expect(screen.getByLabelText('Your reflection').getAttribute('placeholder')).toBe('Write a few lines…');
    expect(await screen.findByText('Only my mentor sees it')).toBeTruthy();
    expect(screen.queryByText(/support-plan/)).toBeNull();
    for (const about of ['How was today\\?', 'One thing you are grateful for', 'Your reflection', 'Share this entry with']) {
      expect(screen.getByRole('button', { name: new RegExp(`About ${about}`) })).toBeTruthy();
    }
    expect(screen.getByRole('radio', { name: 'Rough' })).toBeTruthy();
  });
});

describe('Close your day (D-04)', () => {
  it('closes the day with mood, gratitude and reflection, and says thank you', async () => {
    const user = userEvent.setup();
    vi.mocked(journal.flushEntries).mockResolvedValue({ sent: 1, streak: 4, offline: false, refused: 0 });
    const view = open();
    const invalidate = vi.spyOn(view.queryClient, 'invalidateQueries');
    expect(await screen.findByText('1 of 2 done · locks 11:00pm')).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'Good' }));
    await user.type(screen.getByLabelText('One thing you are grateful for'), 'Praying Fajr with my father');
    await user.type(screen.getByLabelText('Your reflection'), 'A steady day.');
    expect(screen.getByText('Fajr')).toBeTruthy();
    expect(screen.getByText('Walk 6,000 steps')).toBeTruthy();
    await user.click(screen.getByRole('switch', { name: /My buddy \(Halimah\)/ }));
    await user.click(screen.getByRole('button', { name: 'Close my day' }));
    expect(await screen.findByText('Jazaakumullahu khayran for showing up today.')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/^Saved\..* 4 days of gratitude\.$/);
    expect(journal.pendingEntries(TEST_USER.id)[0]?.share_with).toEqual(['buddy']);
    // D-18: the past entries are on the thanks screen too.
    expect(screen.getByRole('heading', { name: 'Your past entries' })).toBeTruthy();
    // Live bug (4 Dec): the list kept yesterday's state; today's entry must be fetched in.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['journal-history'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['gratitude-streak'] });
    // G-04: the XP and the belt it may have earned are read again for Today.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['my-day', TEST_SPACE.id] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['my-belt', TEST_SPACE.id] });
  });

  it('M-12: an empty form can\'t be closed; one answer is enough, and it says what really happened', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-10T20:40:00Z') });
    try {
      const user = userEvent.setup();
      vi.mocked(journal.flushEntries).mockResolvedValue({ sent: 1, streak: null, offline: false, refused: 0 });
      open();
      const button = await screen.findByRole('button', { name: 'Close my day' });
      expect(button.hasAttribute('disabled')).toBe(true);
      expect(screen.getByText('Answer at least one question to close your day.')).toBeTruthy();
      await user.type(screen.getByLabelText('One thing you are grateful for'), '   ');
      expect(button.hasAttribute('disabled')).toBe(true);
      await user.click(screen.getByRole('radio', { name: 'Rough' }));
      expect(button.hasAttribute('disabled')).toBe(false);
      expect(screen.queryByText('Answer at least one question to close your day.')).toBeNull();
      await user.click(button);
      expect((await screen.findByRole('status')).textContent).toBe('Saved. You can still tick until 11:00pm.');
      expect(screen.queryByText(/Your day is closed/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes offline: saved on the phone, synced later', async () => {
    const user = userEvent.setup();
    vi.mocked(journal.flushEntries).mockResolvedValue({ sent: 0, streak: null, offline: true, refused: 0 });
    open();
    await user.type(await screen.findByLabelText('One thing you are grateful for'), 'Sleep');
    await user.click(screen.getByRole('button', { name: 'Close my day' }));
    expect(await screen.findByText("Saved on this phone. It'll sync when you're back online.")).toBeTruthy();
    await waitFor(() => expect(journal.pendingEntries(TEST_USER.id)).toHaveLength(1));
    expect(journal.pendingEntries(TEST_USER.id)[0]).toMatchObject({ day: '2027-03-10', gratitude: 'Sleep', share_with: [] });
  });

  it('keeps what was typed across a refresh', async () => {
    const user = userEvent.setup();
    const first = open();
    await user.type(await screen.findByLabelText('One thing you are grateful for'), 'Half a thought');
    first.unmount();
    open();
    await waitFor(() => expect((screen.getByLabelText('One thing you are grateful for') as HTMLInputElement).value).toBe('Half a thought'));
  });

  it('shares with any of family, buddy and mentor that the member has; private by default (D-18)', async () => {
    open();
    expect(await screen.findByRole('switch', { name: /My family/ })).toBeTruthy();
    expect(screen.getByRole('switch', { name: /My buddy \(Halimah\)/ }).getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByRole('switch', { name: /My mentor/ })).toBeNull();
  });

  it('lists past entries: date, mood, gratitude, prompt, reflection or voice note, and who it was shared with (D-18)', async () => {
    const user = userEvent.setup();
    open();
    // UI audit finding 30: past entries sit behind a "Past entries" row.
    await user.click(await screen.findByText('Past entries', { selector: 'summary' }));
    const list = await screen.findByRole('heading', { name: 'Your past entries' });
    expect(list).toBeTruthy();
    expect(screen.getByText('4 days of gratitude in a row')).toBeTruthy();
    expect(screen.getByText('March 2027')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next month' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Tue 9 Mar')).toBeTruthy();
    expect(screen.getByText('Where did my time go today?')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Play voice note from you, 0:42/ })).toBeTruthy();
    expect(screen.getByText('Shared with your buddy')).toBeTruthy();
    expect(screen.getByText('A hard day, but I prayed.')).toBeTruthy();
    expect(screen.getByText('Private')).toBeTruthy();
  });

  it('shows photos moved from the old app with an entry (MG-01)', async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByText('Past entries', { selector: 'summary' }));
    const first = await screen.findByAltText('Photo 1 of 2 from this entry');
    expect(first.getAttribute('src')).toBe('https://files.example.test/img-a');
    expect(screen.getByAltText('Photo 2 of 2 from this entry').getAttribute('src')).toBe('https://files.example.test/img-b');
  });
});

// QA-1c (#27, 19 Dec): "Tomorrow starts with" said "Fajr / Fajr / Fajr / Read 2 pages of Qur'an / Dhuhr / Dhuhr".
describe('QA-1c: Tomorrow starts with', () => {
  it('shows each time once, then its actions; the prayer itself is named as Today names it (N-21)', () => {
    expect(journal.tomorrowGroups([
      { title: 'Fajr', anchor: 'after_fajr', at_time: null, must: true },
      { title: "Read 2 pages of Qur'an", anchor: 'after_fajr', at_time: null, must: false },
      { title: 'Dhuhr', anchor: 'after_zuhr', at_time: null, must: true },
      { title: 'Walk', anchor: 'after_asr', at_time: null, must: false },
    ])).toEqual([
      { when: 'Fajr', actions: [{ title: 'Pray Fajr', must: true }, { title: "Read 2 pages of Qur'an", must: false }] },
      { when: 'Dhuhr', actions: [{ title: 'Pray Dhuhr', must: true }] },
    ]);
  });

  it('on the screen: no label twice', async () => {
    const view = renderApp('/today/close');
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), DAY);
    view.queryClient.setQueryData(['tomorrow-actions', TEST_SPACE.id], [
      { title: 'Fajr', anchor: 'after_fajr', at_time: null, must: true },
      { title: "Read 2 pages of Qur'an", anchor: 'after_fajr', at_time: null, must: false },
      { title: 'Dhuhr', anchor: 'after_zuhr', at_time: null, must: true },
    ]);
    view.queryClient.setQueryData(['has-mentor', TEST_SPACE.id, TEST_USER.id], false);
    view.queryClient.setQueryData(['gratitude-streak', TEST_SPACE.id, TEST_USER.id], 4);
    view.queryClient.setQueryData(journal.pastEntriesKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'), PAST);
    const heading = await screen.findByRole('heading', { name: 'Tomorrow starts with' });
    const rows = [...heading.nextElementSibling!.children].map((r) => r.textContent);
    expect(rows).toEqual(["FajrPray FajrMUST · Read 2 pages of Qur'an", 'DhuhrPray DhuhrMUST']);
  });
});
