// The new-belt sheet opens by itself and its file loads on its own. If that file can't be fetched (a poor connection, or a
// version that has gone), Today must stay as it is: the sheet opens another time.
import { screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { myBeltKey } from '../../lib/belts';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

const asked = vi.hoisted(() => ({ times: 0 }));
vi.mock('./BeltSheet', () => { asked.times += 1; throw new Error('Failed to fetch dynamically imported module'); });

const DAY = {
  day: '2027-03-10',
  now: '2027-03-10T12:00:00Z',
  lock_at: '2027-03-10T22:00:00Z',
  time_zone: 'Africa/Lagos',
  standard_pct: 80,
  tasks: [
    { id: 't1', title: 'Pray Fajr on time', anchor: 'at_time', at_time: '05:20', must: true, goal_id: 'g1', pillar: 'faith', done: true },
    { id: 't2', title: "Read 2 pages of Qur'an", anchor: 'after_fajr', at_time: null, must: false, goal_id: 'g1', pillar: 'faith', done: false },
    { id: 't3', title: 'Walk 6,000 steps', anchor: 'evening', at_time: null, must: false, goal_id: 'g2', pillar: 'health', done: false },
  ],
  result: null,
  yesterday: null,
  stats: { coins: 46, xp: 2860, streak: 12, best_streak: 20 },
  week: { on_track: 3, closed: 3 },
  family: {
    id: 'f1',
    name: 'Ihsan',
    members: [
      { user_id: TEST_USER.id, first_name: 'Amina', me: true, buddy: false, pct: 33 },
      { user_id: 'u2', first_name: 'Halimah', me: false, buddy: true, pct: 100 },
      { user_id: 'u3', first_name: 'Yusuf', me: false, buddy: false, pct: null },
    ],
  },
  has_goals: true,
  plan_month: null,
} as MyDay;

it('keeps Today on the screen when the new-belt sheet cannot be loaded', async () => {
  const view = renderApp('/today');
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), DAY);
  view.queryClient.setQueryData(myBeltKey(TEST_SPACE.id, TEST_USER.id), { belt: 'green', unseen: { belt: 'green', reached_at: '2027-03-10T12:00:00Z' } });
  await waitFor(() => expect(asked.times).toBeGreaterThan(0));
  expect(await screen.findByRole('checkbox', { name: /Read 2 pages/ })).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText(/went wrong/i)).toBeNull();
});
