import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as goals from '../../lib/goals';
import { firstDayKey } from '../../lib/weeklyStory';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

/** GOAL-SAVED (Muheez, 31 Dec): a new goal says it's saved, and on a month's last day the next month's goals show on Goals. */
const DEC = '2026-12-01';
const JAN = '2027-01-01';
const goal = (id: string, month: string, title: string): goals.Goal => ({
  id, month, pillar: 'health', title, why: '', target_value: 30, target_unit: 'walks', position: 0, dropped_from: null,
  actions: [{ id: `t-${id}`, title: `${title}: action`, schedule: 'daily', days: null, anchor: 'after_asr', at_time: null, must: false, starts: month }],
});

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

function goalsOn(now: Date, dec: goals.Goal[], jan: goals.Goal[]) {
  vi.setSystemTime(now);
  const view = renderApp('/goals');
  view.queryClient.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, DEC), dec);
  view.queryClient.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, JAN), jan);
  for (const m of [DEC, JAN]) view.queryClient.setQueryData(goals.goalProgressKey(TEST_SPACE.id, TEST_USER.id, m), new Map());
  view.queryClient.setQueryData(firstDayKey(TEST_SPACE.id, TEST_USER.id), '2026-03-02');
  return view;
}

describe('GOAL-SAVED: next month on the last day', () => {
  for (const [hour, minute] of [[0, 30], [11, 0], [12, 30], [23, 30]] as const) {
    it(`31 December ${hour}:${minute}: January's goals show under December's, and say when they start`, async () => {
      goalsOn(new Date(2026, 11, 31, hour, minute), [goal('d1', DEC, 'Old goal')], [goal('j1', JAN, 'New goal'), goal('j2', JAN, 'Other goal')]);
      expect(await screen.findByRole('heading', { name: 'Your January goals' })).toBeTruthy();
      expect(screen.getByText('Saved. They start tomorrow, Fri 1 Jan.')).toBeTruthy();
      expect(screen.getByText('Old goal')).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: /New goal/ }));
      expect(screen.getByRole('link', { name: 'Edit goal' }).getAttribute('href')).toBe('/goals/j1/edit?month=2027-01-01');
    });
  }

  it('with no goals this month, the saved ones show instead of "Your month starts with one goal."', async () => {
    goalsOn(new Date(2026, 11, 31, 11, 0), [], [goal('j1', JAN, 'New goal')]);
    expect(await screen.findByText('Saved. It starts tomorrow, Fri 1 Jan.')).toBeTruthy();
    expect(screen.queryByText('Your month starts with one goal.')).toBeNull();
    expect(screen.getByRole('link', { name: 'Add another goal' }).getAttribute('href')).toBe('/goals/new');
  });

  it('nothing saved for January yet, or a day that isn’t the last: no January list', async () => {
    const view = goalsOn(new Date(2026, 11, 31, 11, 0), [goal('d1', DEC, 'Old goal')], []);
    expect(await screen.findByText('Old goal')).toBeTruthy();
    expect(screen.queryByText('Your January goals')).toBeNull();
    view.unmount();
    goalsOn(new Date(2026, 11, 30, 23, 30), [goal('d1', DEC, 'Old goal')], [goal('j1', JAN, 'New goal')]);
    expect(await screen.findByText('Old goal')).toBeTruthy();
    expect(screen.queryByText('Your January goals')).toBeNull();
  });

  it('on the 1st they are simply this month’s goals', async () => {
    goalsOn(new Date(2027, 0, 1, 0, 30), [goal('d1', DEC, 'Old goal')], [goal('j1', JAN, 'New goal')]);
    expect(await screen.findByText('New goal')).toBeTruthy();
    expect(screen.queryByText('Your January goals')).toBeNull();
    expect(screen.queryByText('Old goal')).toBeNull();
  });
});

describe('GOAL-SAVED: a new goal says so', () => {
  for (const [now, line] of [
    [new Date(2026, 11, 31, 11, 0), 'Saved. “Walk every day” starts tomorrow, Fri 1 Jan.'],
    [new Date(2027, 0, 12, 12, 0), 'Saved. “Walk every day” starts tomorrow, Wed 13 Jan.'],
  ] as const) {
    it(line, async () => {
      vi.setSystemTime(now);
      const save = vi.spyOn(goals, 'saveGoal').mockResolvedValue('new-id' as never);
      const view = renderApp('/goals/new?template=walk');
      for (const m of [DEC, JAN]) {
        view.queryClient.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, m), []);
        view.queryClient.setQueryData(goals.goalProgressKey(TEST_SPACE.id, TEST_USER.id, m), new Map());
      }
      await userEvent.click(await screen.findByRole('button', { name: 'Save goal' }));
      await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      expect((await screen.findByText(line)).getAttribute('role')).toBe('status');
    });
  }
});
