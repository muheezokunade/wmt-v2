import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as journal from '../../lib/journal';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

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
  family: { id: 'f', name: 'Ihsan', members: [] }, has_goals: true, plan_month: null,
};

function open() {
  const view = renderApp('/today/close');
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), DAY);
  view.queryClient.setQueryData(['tomorrow-actions', TEST_SPACE.id], [
    { title: 'Fajr', anchor: 'at_time', at_time: '05:24:00', must: true },
    { title: 'Walk 6,000 steps', anchor: 'any_time', at_time: null, must: false },
  ]);
  return view;
}

describe('Close your day (D-04)', () => {
  it('closes the day with mood, gratitude and reflection, and says thank you', async () => {
    const user = userEvent.setup();
    vi.mocked(journal.flushEntries).mockResolvedValue({ sent: 1, streak: 4, offline: false, refused: 0 });
    open();
    expect(await screen.findByText('1 of 2 done · locks at 11pm')).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'Good' }));
    await user.type(screen.getByLabelText('One thing you are grateful for'), 'Praying Fajr with my father');
    await user.type(screen.getByLabelText('Your reflection'), 'A steady day.');
    expect(screen.getByText('Fajr')).toBeTruthy();
    expect(screen.getByText('Walk 6,000 steps')).toBeTruthy();
    await user.click(screen.getByRole('switch', { name: /Share my reflection with Ihsan family/ }));
    await user.click(screen.getByRole('button', { name: 'Close my day' }));
    expect(await screen.findByText('JazakAllahu khayran for showing up today.')).toBeTruthy();
    expect(screen.getByText('4 days of gratitude')).toBeTruthy();
  });

  it('closes offline: saved on the phone, synced later', async () => {
    const user = userEvent.setup();
    vi.mocked(journal.flushEntries).mockResolvedValue({ sent: 0, streak: null, offline: true, refused: 0 });
    open();
    await user.type(await screen.findByLabelText('One thing you are grateful for'), 'Sleep');
    await user.click(screen.getByRole('button', { name: 'Close my day' }));
    expect(await screen.findByText("Saved on this phone. It'll sync when you're back online.")).toBeTruthy();
    await waitFor(() => expect(journal.pendingEntries()).toHaveLength(1));
    expect(journal.pendingEntries()[0]).toMatchObject({ day: '2027-03-10', gratitude: 'Sleep', share_with_family: false });
  });

  it('keeps what was typed across a refresh', async () => {
    const user = userEvent.setup();
    const first = open();
    await user.type(await screen.findByLabelText('One thing you are grateful for'), 'Half a thought');
    first.unmount();
    open();
    await waitFor(() => expect((screen.getByLabelText('One thing you are grateful for') as HTMLInputElement).value).toBe('Half a thought'));
  });
});
