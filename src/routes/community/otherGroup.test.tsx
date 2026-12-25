// Claude 1's walk through Groups (#27, 23 Dec): in a group that isn't WMT, no page may say a post goes to "all of WMT",
// a free group says it's free instead of "…", and a group closed under an open page is given as the reason.
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import * as goals from '../../lib/goals';
import * as membership from '../../lib/membership';
import { addActionOnPage } from '../../test/goalPage';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/goals', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/goals')>()), saveGoal: vi.fn() }));
const CIRCLE = { ...TEST_SPACE, id: 'circle', slug: 'study-circle', name: 'Study Circle' };
afterEach(() => { vi.clearAllMocks(); window.localStorage.clear(); });

it.each([[CIRCLE, 'Study Circle'], [TEST_SPACE, 'WMT']])('says who sees a post by the group’s own name (%#)', async (space, word) => {
  const view = renderApp('/community/new', { spaces: [space] });
  expect(await screen.findByRole('radio', { name: `All of ${word}` })).toBeTruthy();
  view.unmount();
  renderApp('/community', { spaces: [space] });
  expect(await screen.findByText(`Your family and all of ${word}`)).toBeTruthy();
});

const open = (role: 'member' | 'owner') => {
  const view = renderApp('/you/membership', { spaces: [{ ...CIRCLE, role }] });
  view.queryClient.setQueryData(membership.membershipKey(CIRCLE.id, TEST_USER.id), NOTHING);
};
const NOTHING = { plan: null, subscription: null, card: null, payments: [] } as unknown as membership.Membership;
it('a free group says so, with no empty card and payments', async () => {
  open('member');
  expect(await screen.findByText('Study Circle is free.')).toBeTruthy();
  expect(screen.getByText('There’s nothing to pay in this group.')).toBeTruthy();
  expect(document.body.textContent).not.toContain('…');
  for (const name of ['Card', 'Payments']) expect(screen.queryByRole('heading', { name })).toBeNull();
});
it('someone who runs another group doesn’t pay for that group', async () => {
  open('owner');
  expect(await screen.findByText('You don’t pay for Study Circle.')).toBeTruthy();
});

it('a goal saved after the group has closed says why, and keeps what was typed', async () => {
  const user = userEvent.setup();
  vi.mocked(goals.saveGoal).mockRejectedValue(new goals.GoalError('space_paused'));
  renderApp('/goals/new', { spaces: [CIRCLE] });
  await user.type(await screen.findByLabelText('What do you want to achieve?'), 'Read daily');
  // GOAL-TIME: the target is set in its own sheet.
  await user.click(screen.getByRole('button', { name: /^Target this month/ }));
  await user.type(screen.getByLabelText('Target number'), '30');
  await user.type(screen.getByLabelText('What are you counting?'), 'pages');
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }));
  await addActionOnPage(user, 'Read a page');
  await user.click(screen.getByRole('button', { name: 'Save goal' }));
  expect(await screen.findByText('This group is closed or paused, so nothing can change until it opens again.')).toBeTruthy();
  expect(window.localStorage.getItem('wmt.goal-drafts.v1')).toContain('Read daily');
});
