// ADD-ACTION (Muheez, 22 Dec, #27): a member adds actions to a goal she already has on any day, herself; they count
// from the next day. Changing or deleting what she has still waits for the window.
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActionTarget } from '../../lib/actionTarget';
import * as goals from '../../lib/goals';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/actionTarget', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/actionTarget')>();
  return { ...real, setActionTarget: vi.fn().mockResolvedValue('In the masjid') };
});
vi.mock('../../lib/goals', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/goals')>();
  return { ...real, saveGoal: vi.fn(), addGoalActions: vi.fn() };
});

const FEB = '2027-02-01';
const GOAL: goals.Goal = {
  id: 'goal-1', month: FEB, pillar: 'faith', title: 'Pray all five on time', why: null, target_value: 150,
  target_unit: 'prayers on time', position: 0, dropped_from: null,
  actions: [{ id: 't1', title: 'Pray Fajr on time', schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: true }],
};
function open() {
  const view = renderApp('/goals/goal-1/edit');
  view.queryClient.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, FEB), [GOAL]);
  return view;
}
async function add(title: string) {
  fireEvent.click(await screen.findByRole('button', { name: /^Add (an|another) action$/ }));
  fireEvent.change(screen.getByPlaceholderText(/Read 2 pages/), { target: { value: title } });
}
const isOff = (name: string) => screen.getByRole('button', { name }).hasAttribute('disabled');

beforeEach(() => {
  window.localStorage.clear(); // KEEP-GOAL: what one test typed isn't the next one's
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 1, 10, 9, 0)); // Wed 10 Feb: the window is shut
  vi.mocked(goals.addGoalActions).mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('ADD-ACTION', () => {
  it('ADD-ACTION-UI-1: mid-month, a new action is sent on its own, and the goal is not saved', async () => {
    open();
    expect(await screen.findByText(/You can still add an action\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    await add('Evening dhikr');
    expect(screen.getByText('Your new action counts from Thu 11 Feb.')).toBeTruthy();
    expect(screen.queryByText(/isn't saved yet/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add the action' }));
    await waitFor(() => expect(goals.addGoalActions).toHaveBeenCalledOnce());
    const [goal, sent] = vi.mocked(goals.addGoalActions).mock.calls[0]!;
    expect(goal).toBe('goal-1');
    expect(sent.map((a) => [a.id, a.title])).toEqual([[undefined, 'Evening dhikr']]);
    expect(goals.saveGoal).not.toHaveBeenCalled();
    // UX Auditor (22 Dec): Goals says it was added and when it starts, since Today won't show it until then.
    expect((await screen.findByText('Added. It starts Thu 11 Feb.')).getAttribute('role')).toBe('status');
  });

  it('ADD-ACTION-UI-7: until its first day, a new action says when it starts', async () => {
    const view = renderApp('/goals/goal-1/edit');
    const pending = { ...GOAL.actions[0]!, id: 't2', title: 'Evening dhikr', target: '20 mins', starts: '2027-02-11' };
    view.queryClient.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, FEB), [{ ...GOAL, actions: [{ ...GOAL.actions[0]!, starts: '2027-02-01' }, pending] }]);
    expect(await screen.findByText('20 mins · Every day · Starts Thu 11 Feb')).toBeTruthy();
    expect(screen.getByText('Every day')).toBeTruthy();
    // In the window a changed action is a new version of one that already counts, so nothing is said.
    expect(goals.startsLine(pending, new Date(2027, 1, 28, 13, 0))).toBe('');
  });

  it('ADD-ACTION-UI-8: a MUST added mid-month says it stays until the window', async () => {
    open();
    await add('Evening dhikr');
    expect(screen.queryByText(/You can't change or remove this/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('switch', { name: 'MUST' }));
    expect(screen.getByText("You can't change or remove this until noon on Sun 28 Feb.")).toBeTruthy();
  });

  it('ADD-ACTION-UI-2: a change to how much each day that was closed without saving is said, and can still be saved', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: /^Pray Fajr on time/ }));
    fireEvent.change(screen.getByLabelText(/How much each day/), { target: { value: 'In the masjid' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('status').textContent).toBe('The change to “Pray Fajr on time” isn\'t saved yet. Open it and tap Save.');
    fireEvent.click(screen.getByRole('button', { name: /^Pray Fajr on time/ }));
    expect(isOff('Save')).toBe(false);
  });

  it('ADD-ACTION-UI-9: with a new action waiting, an amount typed on the open one is said before Add can close the screen', async () => {
    open();
    await add('Evening dhikr');
    fireEvent.click(screen.getByRole('button', { name: /^Pray Fajr on time/ }));
    // M-35: the only field on a set action takes the cursor.
    expect(document.activeElement).toBe(screen.getByLabelText(/How much each day/));
    fireEvent.change(screen.getByLabelText(/How much each day/), { target: { value: 'In the masjid' } });
    expect(screen.getByRole('status').textContent).toBe('The change to “Pray Fajr on time” isn\'t saved yet. It saves when you add the new action.');
    // It can't be saved: nothing is added, and nothing typed is lost.
    vi.mocked(setActionTarget).mockRejectedValueOnce(new Error('network'));
    fireEvent.click(screen.getByRole('button', { name: 'Add the action' }));
    expect(await screen.findByText(/The change to “Pray Fajr on time” didn't save, so nothing was added yet/)).toBeTruthy();
    expect(goals.addGoalActions).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Add the action' }));
    await waitFor(() => expect(goals.addGoalActions).toHaveBeenCalledOnce());
    expect(setActionTarget).toHaveBeenLastCalledWith('t1', 'In the masjid');
  });

  it('ADD-ACTION-UI-10: a saved amount is never called unsaved, even when the goals cannot be read again', async () => {
    const view = open();
    vi.spyOn(view.queryClient, 'invalidateQueries').mockResolvedValue(undefined);
    fireEvent.click(await screen.findByRole('button', { name: /^Pray Fajr on time/ }));
    fireEvent.change(screen.getByLabelText(/How much each day/), { target: { value: 'In the masjid' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved. Today shows it from today.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText(/isn't saved yet/)).toBeNull();
    expect(screen.getByText('In the masjid · Every day')).toBeTruthy();
  });

  it('ADD-ACTION-UI-11: when the window closes on unsaved changes, the goal shows what is set, and keeps the new action', async () => {
    vi.setSystemTime(new Date(2027, 1, 1, 11, 59));
    open();
    fireEvent.change(await screen.findByLabelText('What do you want to achieve?'), { target: { value: 'Pray three on time' } });
    await add('Evening dhikr');
    vi.setSystemTime(new Date(2027, 1, 1, 12, 1));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByText(/^This goal is set for February\./)).toBeTruthy();
    expect(screen.getByText('Pray all five on time')).toBeTruthy();
    expect(screen.queryByText('Pray three on time')).toBeNull();
    expect(screen.getByText('Evening dhikr')).toBeTruthy();
    expect(isOff('Add the action')).toBe(false);
  });

  it('ADD-ACTION-UI-3: two at once, and a new action with no name is not sent', async () => {
    open();
    await add('Evening dhikr');
    fireEvent.click(screen.getByRole('button', { name: /^Add (an|another) action$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 actions' }));
    expect(await screen.findByText('Every action needs a name.')).toBeTruthy();
    expect(goals.addGoalActions).not.toHaveBeenCalled();
  });

  it('ADD-ACTION-UI-4: an action already on the goal is explained, and her words stay', async () => {
    vi.mocked(goals.addGoalActions).mockRejectedValue(new goals.GoalError('already_there'));
    open();
    await add('Pray Fajr on time');
    fireEvent.click(screen.getByRole('button', { name: 'Add the action' }));
    // The message sits with the button, which is always on screen, and the action it's about is marked.
    const said = await screen.findByText('That action is already on this goal.');
    expect(said.closest('[data-save-bar]')).toBe(screen.getByRole('button', { name: 'Add the action' }).closest('[data-save-bar]'));
    expect(said.closest('[data-save-bar]')).toBeTruthy();
    expect(screen.getByPlaceholderText(/Read 2 pages/).getAttribute('aria-invalid')).toBe('true');
    expect(isOff('Add the action')).toBe(false);
  });

  it('ADD-ACTION-UI-5: on the last day before noon there is no day left, so Add is off', async () => {
    vi.setSystemTime(new Date(2027, 1, 28, 9, 0));
    open();
    expect(await screen.findByText('This goal is set for February. You can change it for March from noon on Sun 28 Feb.')).toBeTruthy();
    expect(isOff('Add another action')).toBe(true);
  });

  it('ADD-ACTION-UI-6: in the window everything saves together, as before', async () => {
    vi.setSystemTime(new Date(2027, 1, 1, 9, 0));
    vi.mocked(goals.saveGoal).mockResolvedValue('goal-1');
    open();
    await add('Evening dhikr');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(goals.saveGoal).toHaveBeenCalledOnce());
    expect(goals.addGoalActions).not.toHaveBeenCalled();
  });
});
