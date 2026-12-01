import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as goals from '../../lib/goals';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/goals', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/goals')>();
  return { ...real, saveGoal: vi.fn(), dropGoal: vi.fn(), confirmMonthPlan: vi.fn() };
});
afterEach(() => vi.clearAllMocks());

const today = new Date();
const month = goals.monthStart(today);

const GOAL: goals.Goal = {
  id: 'goal-1',
  month,
  pillar: 'faith',
  title: 'Pray all five on time',
  why: 'Salah first',
  target_value: 150,
  target_unit: 'prayers on time',
  position: 0,
  dropped_from: null,
  actions: [
    { id: 't1', title: 'Pray Fajr on time', schedule: 'daily', days: null, anchor: 'at_time', at_time: '05:24', must: true },
    { id: 't2', title: "Read 2 pages of Qur'an", schedule: 'daily', days: null, anchor: 'after_fajr', at_time: null, must: false },
  ],
};

function withGoals(path: string, list: goals.Goal[]) {
  const view = renderApp(path);
  view.queryClient.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, month), list);
  return view;
}

describe('goal helpers (D-01)', () => {
  it('words an action the way the canvas does', () => {
    expect(goals.actionWhen(GOAL.actions[0]!)).toBe('Daily · 5:24am');
    expect(goals.actionWhen(GOAL.actions[1]!)).toBe('Daily · after Fajr');
    expect(goals.actionWhen({ schedule: 'days', days: [1, 4], anchor: 'evening', at_time: null })).toBe('Mon, Thu · evening');
    expect(goals.actionWhen({ schedule: 'weekdays', days: null, anchor: 'at_time', at_time: '21:30' })).toBe('Weekdays · 9:30pm');
  });

  it('changes start tomorrow, or on the 1st when planning ahead', () => {
    const d = new Date(2026, 10, 30); // 30 Nov
    expect(goals.isoDate(goals.changesStart(d, '2026-11-01'))).toBe('2026-12-01');
    expect(goals.isoDate(goals.changesStart(new Date(2026, 10, 10), '2026-12-01'))).toBe('2026-12-01');
    expect(goals.isoDate(goals.changesStart(new Date(2026, 10, 10), '2026-11-01'))).toBe('2026-11-11');
  });

  it('refuses vague goals before saving', () => {
    const vague = { month, pillar: 'work' as const, title: 'Be better', why: '', target_value: 0, target_unit: '', actions: [] };
    expect(goals.draftProblems(vague)).toEqual([
      'Give it a target you can count, like 150 prayers on time.',
      'Add at least one daily action.',
    ]);
  });
});

describe('Goals tab (D-01)', () => {
  it('lists this month\'s goals with their target, and opens one to show its actions', async () => {
    const user = userEvent.setup();
    withGoals('/goals', [GOAL]);
    expect(await screen.findByText('1 goal this month')).toBeTruthy();
    const head = screen.getByRole('button', { name: /Pray all five on time/ });
    expect(screen.getByText('150 prayers on time')).toBeTruthy();
    await user.click(head);
    expect(screen.getByText('Pray Fajr on time')).toBeTruthy();
    expect(screen.getByText('MUST')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Edit goal' }).getAttribute('href')).toBe('/goals/goal-1/edit');
  });

  it('starts an empty month with one goal', async () => {
    withGoals('/goals', []);
    expect(await screen.findByText('Your month starts with one goal.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add a goal' }).getAttribute('href')).toBe('/goals/new');
  });
});

describe('Add a goal (D-01: a month set up in minutes)', () => {
  it('saves a new goal with its actions, and says changes start tomorrow', async () => {
    const user = userEvent.setup();
    vi.mocked(goals.saveGoal).mockResolvedValue('new-goal');
    withGoals('/goals/new', []);
    await user.click(await screen.findByRole('radio', { name: 'Health' }));
    await user.type(screen.getByLabelText('Goal'), 'Walk every day');
    await user.type(screen.getByLabelText('Target number'), '30');
    await user.type(screen.getByLabelText('Target unit'), 'walks');
    await user.type(screen.getByLabelText('Action'), 'Walk 20 minutes');
    await user.selectOptions(screen.getByLabelText('When'), 'after_asr');
    expect(screen.getByText(/Changes start tomorrow/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalledTimes(1));
    const [spaceId, draft] = vi.mocked(goals.saveGoal).mock.calls[0]!;
    expect(spaceId).toBe(TEST_SPACE.id);
    expect(draft).toMatchObject({
      pillar: 'health',
      title: 'Walk every day',
      target_value: 30,
      target_unit: 'walks',
      actions: [{ title: 'Walk 20 minutes', schedule: 'daily', anchor: 'after_asr', must: false }],
    });
    expect(await screen.findByText(/goal this month|Your month starts/)).toBeTruthy();
  });

  it('says what is missing instead of saving a vague goal', async () => {
    const user = userEvent.setup();
    withGoals('/goals/new', []);
    await user.type(await screen.findByLabelText('Goal'), 'Read more');
    await user.click(screen.getByRole('button', { name: 'Save goal' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/target you can count/);
    expect(goals.saveGoal).not.toHaveBeenCalled();
  });

  it('edits an existing goal, keeping the action ids so only changes get new versions', async () => {
    const user = userEvent.setup();
    vi.mocked(goals.saveGoal).mockResolvedValue('goal-1');
    withGoals('/goals/goal-1/edit', [GOAL]);
    const title = await screen.findByLabelText('Goal');
    await user.clear(title);
    await user.type(title, 'Pray all five on time, in the masjid');
    await user.click(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalled());
    const draft = vi.mocked(goals.saveGoal).mock.calls[0]![1];
    expect(draft.id).toBe('goal-1');
    expect(draft.actions.map((a) => a.id)).toEqual(['t1', 't2']);
  });
});

describe('Plan the month (D-01)', () => {
  it('keeps by default, lets each goal be changed or dropped, and confirms', async () => {
    const user = userEvent.setup();
    vi.mocked(goals.confirmMonthPlan).mockResolvedValue({ 'goal-1': 'goal-next' });
    withGoals('/goals/plan', [GOAL]);
    expect(await screen.findByRole('radio', { name: 'Keep', checked: true })).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'Drop' }));
    expect(screen.getByText('0 kept · 0 to change · 1 dropped')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Confirm .* plan/ }));
    await waitFor(() =>
      expect(goals.confirmMonthPlan).toHaveBeenCalledWith(TEST_SPACE.id, goals.nextMonthStart(today), [{ goal_id: 'goal-1', decision: 'drop' }]),
    );
  });
});
