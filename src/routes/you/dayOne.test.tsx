import { screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// DAY-ONE (#27, 23 Dec): on the day someone accepts the rules, every page agrees that their first day is tomorrow.
beforeEach(() => window.localStorage.clear());

const before: MyDay = {
  day: '2027-03-10', now: '2027-03-10T12:00:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [], result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 },
  family: null, has_goals: true, plan_month: null,
};
const task: MyDay['tasks'][number] = { id: 't', title: 'Fajr', anchor: 'after_fajr', at_time: null, must: false, goal_id: null, pillar: 'faith', done: false };

function open(path: string, day: Partial<MyDay> = {}, firstDay = true) {
  const view = renderApp(path);
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), { ...before, ...day });
  view.queryClient.setQueryData(['my-tomorrow', TEST_SPACE.id, TEST_USER.id], { day: '2027-03-11', first_day: firstDay, tasks: [task] });
  return view;
}

it.each([
  ['the rules accepted today', {}, 'Your first day is tomorrow'],
  // The welcome saves the goals before the rules page.
  ['the rules not accepted yet, the goals already set', { rules_first: true }, 'No days yet'],
  ['Day 1 itself', { tasks: [task] }, 'Your first day is today'],
])('You: %s', async (_name, day, said) => {
  const view = open('/you', day);
  view.queryClient.setQueryData(['my-last-days', TEST_SPACE.id, TEST_USER.id, '2027-03-10'], []);
  expect(await screen.findByText(said)).toBeTruthy();
});

it('Close your day: no "0 of 0 done", and nothing closes', async () => {
  open('/today/close');
  expect(await screen.findByText('Nothing to tick today.')).toBeTruthy();
  expect(screen.queryByText(/0 of 0|ticking closes/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Close my day' })).toBeTruthy();
});

it('History: days with nothing to do aren’t a start at 0%', async () => {
  const view = open('/you/history');
  const seed = (days: object[]) => view.queryClient.setQueryData(['my-history', TEST_SPACE.id, TEST_USER.id], { days, sleptOff: [], xp: [], coins: [], streak: 0, bestStreak: 0 });
  seed([{ day: '2027-03-09', status: 'no_tasks', pct: 0 }]);
  expect(await screen.findByText('Your history starts once your first day closes.')).toBeTruthy();
  expect(screen.queryByText(/0 of 0/)).toBeNull();
  seed([{ day: '2027-03-09', status: 'no_tasks', pct: 0 }, { day: '2027-03-10', status: 'missed', pct: 0 }]);
  await waitFor(() => expect(screen.getByText(/0 of 1 day counted/)).toBeTruthy());
});

it('Comeback mode: with goals but nothing today, it doesn’t say to add a goal', async () => {
  open('/you/grace/comeback');
  expect(await screen.findByText('Nothing to tick today. Come back on a day with actions.')).toBeTruthy();
});
