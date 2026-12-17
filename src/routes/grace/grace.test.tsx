import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as grace from '../../lib/grace';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/grace', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/grace')>();
  return {
    ...real,
    bookLeave: vi.fn().mockResolvedValue(1),
    requestPardon: vi.fn().mockResolvedValue('p1'),
    votePardon: vi.fn().mockResolvedValue('open'),
    startComeback: vi.fn().mockResolvedValue('2027-03-12'),
    bookPause: vi.fn().mockResolvedValue('2027-03-20'),
  };
});
afterEach(() => vi.clearAllMocks());

const GRACE: grace.Grace = {
  leave: { this_month: 2, next_month: 1 },
  bookedLeave: [],
  pause: null,
  support: null,
  recent: [{ day: '2027-03-08', status: 'missed' }],
  pardonable: [{ member_id: 'u2', first_name: 'Halimah', day: '2027-03-09' }],
  toReview: [{ id: 'r1', member_name: 'Yusuf', buddy_name: 'Ibrahim', day: '2027-03-08', yes: 1, no: 0, panel: 5, my_vote: null }],
};

function open(path: string) {
  const view = renderApp(path);
  view.queryClient.setQueryData(grace.graceKey(TEST_SPACE.id), GRACE);
  return view;
}

describe('Leave and grace (D-06)', () => {
  it('shows leave left, books a leave day, stands in for the buddy, and votes', async () => {
    const user = userEvent.setup();
    open('/you/grace');
    expect(await screen.findByText('leave days left', { exact: false })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Take a leave day' }));
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    await user.type(screen.getByLabelText('Leave day'), tomorrow);
    await user.click(screen.getByRole('button', { name: 'Book' }));
    await waitFor(() => expect(grace.bookLeave).toHaveBeenCalledWith(TEST_SPACE.id, tomorrow));

    expect(screen.getByText(/Halimah missed Tue 9 Mar/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Stand in for 10 coins' }));
    await waitFor(() => expect(grace.requestPardon).toHaveBeenCalledWith(TEST_SPACE.id, 'u2', '2027-03-09'));

    expect(screen.getByText("Ibrahim stood in for Yusuf's Mon 8 Mar.")).toBeTruthy();
    expect(screen.getByText('1 yes · 0 no · a majority of 5 decides')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Grant' }));
    await waitFor(() => expect(grace.votePardon).toHaveBeenCalledWith('r1', true));
  });

  it('opens the note a buddy sent for a missed day', async () => {
    const view = renderApp('/you/grace');
    view.queryClient.setQueryData(grace.graceKey(TEST_SPACE.id), { ...GRACE, buddyNotes: [{ id: 'i9', day: '2027-03-08' }] });
    expect((await screen.findByRole('link', { name: "Hear your buddy's note" })).getAttribute('href')).toBe('/today/item/i9?from=grace');
  });

  it('words what the database refuses', () => {
    expect(grace.graceMessage(new Error('own_pardon'))).toBe('Only your buddy can ask for a pardon for you.');
    expect(grace.graceMessage(new Error('once_in_six_months'))).toBe('You can pause once in 6 months.');
  });

  it('comeback mode: up to 3 focus actions', async () => {
    const user = userEvent.setup();
    const view = renderApp('/you/grace/comeback');
    const now = new Date();
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), {
      day: now.toISOString().slice(0, 10), now: now.toISOString(), lock_at: new Date(now.getTime() + 3_600_000).toISOString(),
      time_zone: 'Africa/Lagos', standard_pct: 80,
      tasks: ['A', 'B', 'C', 'D'].map((x) => ({ id: x, title: `Action ${x}`, anchor: 'any_time', at_time: null, must: false, goal_id: 'g', pillar: 'faith', done: false })),
      result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, family: null,
      has_goals: true, plan_month: null,
    } satisfies MyDay);
    for (const x of ['A', 'B', 'C']) await user.click(await screen.findByRole('button', { name: `Action ${x}` }));
    expect((screen.getByRole('button', { name: 'Action D' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Start comeback mode' }));
    await waitFor(() => expect(grace.startComeback).toHaveBeenCalledWith(TEST_SPACE.id, ['A', 'B', 'C']));
  });

  it('pause: 7 to 30 days from a day ahead', async () => {
    const user = userEvent.setup();
    open('/you/grace/pause');
    await user.selectOptions(await screen.findByLabelText('For'), '10');
    await user.click(screen.getByRole('button', { name: 'Pause' }));
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    await waitFor(() => expect(grace.bookPause).toHaveBeenCalledWith(TEST_SPACE.id, tomorrow, 10));
    expect(await screen.findByText('Pause booked.')).toBeTruthy();
  });
});
