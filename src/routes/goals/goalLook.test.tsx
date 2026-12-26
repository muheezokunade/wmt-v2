// GOAL-LOOK (#27, Reviewer 20 Dec): the Add/Edit goal screen's new layout. Same data and save logic; only the layout
// and look change: a ⋯ menu for Delete, caps section labels with help lines, a pillar track with icons, a −/+ target,
// MUST as a pill, an empty state, a full-width Add an action, the card that says when it starts and a pinned Save.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as goals from '../../lib/goals';
import { addActionOnPage } from '../../test/goalPage';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/goals', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/goals')>();
  return { ...real, saveGoal: vi.fn(), dropGoal: vi.fn() };
});

const FEB = '2027-02-01';
const GOAL: goals.Goal = {
  id: 'goal-1', month: FEB, pillar: 'faith', title: 'Pray all five on time', why: 'Salah first', target_value: 150,
  target_unit: 'prayers on time', position: 0, dropped_from: null,
  actions: [
    { id: 't1', title: 'Pray Fajr on time', schedule: 'daily', days: null, anchor: 'at_time', at_time: '05:24', must: true },
    { id: 't2', title: "Read 2 pages of Qur'an", schedule: 'daily', days: null, anchor: 'after_fajr', at_time: null, must: false },
  ],
};
function open(path: string) {
  const view = renderApp(path);
  view.queryClient.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, FEB), [GOAL]);
  return view;
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 1, 1, 9, 0)); // 1 Feb before noon: the window is open, so February's goal can change
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('GOAL-LOOK: Add/Edit goal', () => {
  it('GOAL-LOOK: Edit has the title, the subline and a ⋯ menu that holds Delete (no Delete link in the body)', async () => {
    open('/goals/goal-1/edit');
    expect(await screen.findByRole('heading', { level: 1, name: 'Edit goal' })).toBeTruthy();
    expect(await screen.findByText('Small actions. Meaningful progress.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Goal options' }));
    const menu = screen.getByRole('dialog', { name: 'Goal options' });
    expect(within(menu).getByRole('button', { name: 'Delete goal' }).hasAttribute('disabled')).toBe(false);
    expect(within(menu).getByText('Its daily actions stop tomorrow. Your history stays.')).toBeTruthy();
  });

  it('a moment with no width leaves the goal and why boxes the height they were', async () => {
    let width = 358;
    const size = (name: 'clientWidth' | 'scrollHeight', get: () => number) => vi.spyOn(Element.prototype, name, 'get').mockImplementation(get);
    size('clientWidth', () => width);
    size('scrollHeight', () => (width ? 118 : 2692)); // with no width, every word is a line of its own
    open('/goals/goal-1/edit');
    const title = await screen.findByLabelText('What do you want to achieve?');
    await waitFor(() => expect(title.style.height).toBe('118px'));
    width = 0;
    fireEvent(window, new Event('resize'));
    expect(title.style.height).toBe('118px');
    vi.restoreAllMocks();
  });

  it('GOAL-LOOK: deleting from the menu still asks first and drops the goal', async () => {
    vi.mocked(goals.dropGoal).mockResolvedValue(undefined as never);
    const browser = vi.spyOn(window, 'confirm').mockReturnValue(true);
    open('/goals/goal-1/edit');
    const ask = async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Goal options' }));
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Goal options' })).getByRole('button', { name: 'Delete goal' }));
      return screen.getByRole('dialog', { name: /^Delete “.+”\?$/ });
    };
    // M-21: the app's own sheet asks, naming the goal; Keep it changes nothing.
    fireEvent.click(within(await ask()).getByRole('button', { name: 'Keep it' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(goals.dropGoal).not.toHaveBeenCalled();
    fireEvent.click(within(await ask()).getByRole('button', { name: 'Delete goal' }));
    await waitFor(() => expect(goals.dropGoal).toHaveBeenCalledWith('goal-1'));
    expect(browser).not.toHaveBeenCalled();
    browser.mockRestore();
  });

  it('GOAL-LOOK: the sections are labelled, with their help lines', async () => {
    open('/goals/new');
    // GOAL-TIME (c449): the goal, Part of life, two rows that open sheets, then the actions.
    for (const label of ['What do you want to achieve?', 'Part of life', 'Why it matters (optional)', 'Target this month', 'What will you do for it?']) {
      expect((await screen.findAllByText(label)).length).toBeGreaterThan(0);
    }
    expect(screen.getByText('Add your reason')).toBeTruthy();
    expect(screen.getByText('Set a number to aim for')).toBeTruthy();
    expect(screen.getByText('You tick these on Today.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Target this month/ }));
    expect(screen.getByLabelText('What are you counting?')).toBeTruthy(); // M-34: the unit is a field of its own
    expect(screen.getByText('e.g. 150 prayers on time, 12 lessons, 30 days')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: /^Why it matters/ }));
    expect(screen.getByText('What would reaching this goal mean to you?')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'New goal' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Goal options' })).toBeNull();
  });

  it('GOAL-LOOK: the pillar is still one radio group of four', async () => {
    const user = userEvent.setup();
    open('/goals/new');
    const group = await screen.findByRole('radiogroup', { name: 'Part of life' });
    expect(within(group).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Faith', 'Health', 'Learning', 'Work']);
    await user.click(within(group).getByRole('radio', { name: 'Work' }));
    expect(within(group).getByRole('radio', { name: 'Work' }).getAttribute('aria-checked')).toBe('true');
    expect(within(group).getByRole('radio', { name: 'Faith' }).getAttribute('aria-checked')).toBe('false');
  });

  it('GOAL-LOOK: − and + change the target, which can also be typed, and never goes below 0', async () => {
    const user = userEvent.setup();
    open('/goals/goal-1/edit');
    await user.click(await screen.findByRole('button', { name: /^Target this month150 prayers on time/ }));
    const number = screen.getByLabelText('Target number') as HTMLInputElement;
    expect(number.value).toBe('150');
    await user.click(screen.getByRole('button', { name: 'Raise the target' }));
    expect(number.value).toBe('151');
    await user.click(screen.getByRole('button', { name: 'Lower the target' }));
    await user.click(screen.getByRole('button', { name: 'Lower the target' }));
    expect(number.value).toBe('149');
    await user.clear(number);
    expect(number.value).toBe('');
    expect(screen.getByRole('button', { name: 'Lower the target' }).hasAttribute('disabled')).toBe(true);
    // An empty target can't be Done; Cancel changes nothing.
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }).hasAttribute('disabled')).toBe(true);
    await user.type(number, '30');
    expect(number.value).toBe('30');
    expect((screen.getByLabelText('What are you counting?') as HTMLInputElement).value).toBe('prayers on time');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: /^Target this month30 prayers on time/ })).toBeTruthy();
  });

  it('GOAL-LOOK: MUST is a pill on its action, and removing every action shows the empty state', async () => {
    const user = userEvent.setup();
    open('/goals/new');
    // GOAL-TIME: a new goal starts with no action, so the empty state shows until one is added.
    expect(await screen.findByText('Big goals begin with small actions.')).toBeTruthy();
    await addActionOnPage(user, 'Pray Fajr on time', () => user.click(screen.getByRole('switch', { name: 'MUST' })));
    expect(screen.queryByText('Big goals begin with small actions.')).toBeNull();
    expect(screen.getByRole('button', { name: /^Pray Fajr on time/ }).textContent).toContain('MUST');
    // Undo takes it away again; added once more, it can be removed from its own page.
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('Big goals begin with small actions.')).toBeTruthy();
    await addActionOnPage(user, 'Pray Fajr on time');
    await user.click(screen.getByRole('button', { name: /^Pray Fajr on time/ }));
    expect(screen.getByRole('heading', { name: 'Change action' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Remove this action' }));
    expect(screen.getByText('Big goals begin with small actions.')).toBeTruthy();
    expect(screen.getByText('Removed.')).toBeTruthy();
  });

  it('GOAL-LOOK: the card says when changes start, and Save says what it does', async () => {
    open('/goals/goal-1/edit');
    expect(await screen.findByText('Your changes start today, Mon 1 Feb.')).toBeTruthy();
    expect(screen.queryByText('Commitment window')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
    expect(screen.getAllByText('MUST', { selector: 'span' })).toHaveLength(1);
  });

  it('GOAL-LOOK: the screen has no tab bar, because Save is pinned to the bottom', async () => {
    open('/goals/new');
    await screen.findByRole('heading', { level: 1, name: 'New goal' });
    expect(screen.queryByRole('navigation', { name: /tabs|main/i })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save goal' })).toBeTruthy();
  });
});
