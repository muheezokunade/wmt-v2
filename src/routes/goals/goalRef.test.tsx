// GOAL-REF (Reviewer, #27, 19 Dec): an action's daily target ("15-20 mins"), as the old app showed it. The action
// editor edits it, any day (the goal may be locked); Today shows it under the action's name.
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as goals from '../../lib/goals';
import { cleanTarget, taskTargetsKey } from '../../lib/actionTarget';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/goals', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/goals')>();
  return { ...real, saveGoal: vi.fn(), dropGoal: vi.fn(), confirmMonthPlan: vi.fn() };
});
vi.mock('../../lib/actionTarget', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/actionTarget')>();
  return { ...real, setActionTarget: vi.fn().mockResolvedValue('20 mins') };
});
vi.mock('../../lib/ticks', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/ticks')>();
  return { ...real, flushTicks: vi.fn().mockResolvedValue({ sent: 0, refused: [], offline: true }) };
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 15, 10, 0)); // 15 Jan: the goal is locked
  window.localStorage.clear();
});
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

const JAN = '2027-01-01';
const GOAL: goals.Goal = {
  id: 'goal-1', month: JAN, pillar: 'faith', title: 'Consistent night prayer', why: null, target_value: 30, target_unit: 'nights',
  position: 0, dropped_from: null,
  actions: [
    { id: 't1', title: 'Pray Qiyaamul Layl', schedule: 'daily', days: null, anchor: 'after_isha', at_time: null, must: false, target: '15-20 mins' },
    { id: 't2', title: 'Read before bed', schedule: 'daily', days: null, anchor: 'evening', at_time: null, must: false, target: null },
  ],
};

describe('GOAL-REF: the daily target', () => {
  it('GOAL-REF: is trimmed, its spaces collapsed, cut to 60, and empty means none', () => {
    expect(cleanTarget('  15-20    mins ')).toBe('15-20 mins');
    expect(cleanTarget('x'.repeat(80))).toHaveLength(60);
    expect(cleanTarget('   ')).toBeNull();
  });

  it('GOAL-REF: the goal page shows each action\'s target, and a saved action\'s target saves at once mid-month', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { setActionTarget } = await import('../../lib/actionTarget');
    const view = renderApp('/goals/goal-1/edit');
    view.queryClient.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, JAN), [GOAL]);
    expect(await screen.findByText('15-20 mins · Daily · after Isha')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save changes' }).hasAttribute('disabled')).toBe(true);
    await user.click(screen.getByRole('button', { name: /^Pray Qiyaamul Layl/ }));
    const field = screen.getByLabelText(/Daily target/);
    expect((field as HTMLInputElement).value).toBe('15-20 mins');
    await user.clear(field);
    await user.type(field, '20 mins');
    await user.click(screen.getByRole('button', { name: 'Save target' }));
    expect(setActionTarget).toHaveBeenCalledWith('t1', '20 mins');
    expect((await screen.findByRole('status')).textContent).toContain('Today shows it from today');
    expect(goals.saveGoal).not.toHaveBeenCalled();
  });

  it('GOAL-REF: Today shows the target under the action\'s name', async () => {
    const data = {
      day: '2027-01-15', now: '2027-01-15T10:00:00Z', lock_at: '2027-01-15T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
      tasks: [
        { id: 't1', title: 'Pray Qiyaamul Layl', anchor: 'any_time', at_time: null, must: false, goal_id: 'goal-1', pillar: 'faith', done: false },
        { id: 't2', title: 'Read before bed', anchor: 'any_time', at_time: null, must: false, goal_id: 'goal-1', pillar: 'faith', done: false },
      ],
      result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 },
      family: null, has_goals: true, plan_month: null,
    } as unknown as MyDay;
    const view = renderApp('/today');
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), data);
    view.queryClient.setQueryData(taskTargetsKey(['t1', 't2']), new Map([['t1', '15-20 mins']]));
    const row = await screen.findByRole('checkbox', { name: /^Pray Qiyaamul Layl, 15-20 mins/ });
    expect(within(row).getByText('15-20 mins')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /^Read before bed,/ }).textContent).not.toContain('mins');
  });
});
