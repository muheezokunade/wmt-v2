// EXCUSED-2 (#27, 20 Dec): in Add and Edit goal, sisters see "Skip on excused days" on each action, with its
// "What's this?"; brothers never see it. The choice is saved with the action.
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as goals from '../../lib/goals';
import { EXCUSED_HELP } from '../../lib/excused';
import { profileKey } from '../../lib/you';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/goals', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/goals')>();
  return { ...real, saveGoal: vi.fn(), dropGoal: vi.fn(), confirmMonthPlan: vi.fn() };
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 1, 1, 9, 0)); // 1 Feb before noon: edits save and start today
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const FEB = '2027-02-01';
const GOAL: goals.Goal = {
  id: 'goal-1', month: FEB, pillar: 'faith', title: 'Closer to the Quran', why: null, target_value: 28, target_unit: 'days',
  position: 0, dropped_from: null,
  actions: [{ id: 't2', title: 'Read from the Mushaf', schedule: 'daily', days: null, anchor: 'after_fajr', at_time: null, must: false, excused: false }],
};

/** GOAL-TIME: on the action's page, More may already be open when the action has more set. */
async function openMore(user: ReturnType<typeof userEvent.setup>) {
  const more = screen.getByRole('button', { name: 'More' });
  if (more.getAttribute('aria-expanded') !== 'true') await user.click(more);
}
function edit(gender: 'sister' | 'brother') {
  const view = renderApp('/goals/goal-1/edit');
  view.queryClient.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, FEB), [GOAL]);
  view.queryClient.setQueryData(profileKey(TEST_USER.id), { id: TEST_USER.id, first_name: 'Amina', gender, time_zone: 'Africa/Lagos' });
  return view;
}

describe('EXCUSED-2 in the goal editor', () => {
  it('EXCUSED-2-UI-6: a sister marks an action "Skip on excused days", and it saves with the action', async () => {
    const user = userEvent.setup();
    vi.mocked(goals.saveGoal).mockResolvedValue('goal-1');
    edit('sister');
    await user.click(await screen.findByRole('button', { name: /^Read from the Mushaf/ }));
    await openMore(user);
    const toggle = screen.getByRole('switch', { name: /^Skip on excused days/ });
    expect(toggle.getAttribute('aria-checked') ?? String((toggle as HTMLInputElement).checked)).toMatch(/false/);
    await user.click(toggle);
    // GOAL-TIME: the action's own page saves it to the goal, and the goal saves from its page.
    await user.click(screen.getByRole('button', { name: 'Save this action' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalled());
    expect(vi.mocked(goals.saveGoal).mock.calls[0]![1].actions[0]).toMatchObject({ id: 't2', excused: true });
  });

  it('EXCUSED-2-UI-7: its "What\'s this?" says what set aside means', async () => {
    expect(EXCUSED_HELP).toBe(
      "On your excused days, this action is set aside: it won't count for or against your day, and a MUST won't be a MUST. Use it for actions you don't do on those days, like a prayer you set yourself or reading from the Mushaf.",
    );
    const user = userEvent.setup();
    edit('sister');
    await user.click(await screen.findByRole('button', { name: /^Read from the Mushaf/ }));
    await openMore(user);
    await user.click(screen.getByRole('button', { name: 'About Skip on excused days' }));
    expect((await screen.findByRole('dialog', { name: 'Skip on excused days' })).textContent).toContain(EXCUSED_HELP);
  });

  it('EXCUSED-2-UI-8: brothers never see it', async () => {
    const user = userEvent.setup();
    edit('brother');
    await user.click(await screen.findByRole('button', { name: /^Read from the Mushaf/ }));
    await openMore(user);
    expect(screen.getByRole('switch', { name: 'MUST' })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: /^Skip on excused days/ })).toBeNull();
  });
});
