// PARDON-NO-PANEL (Reviewer, #830 27 Dec c663): nobody is offered a pardon that can't be asked for, and an error shows
// beside the button that caused it. Made-up members.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as grace from '../../lib/grace';
import { spaceRulesKey, type SpaceRules } from '../../lib/onboarding';
import { TEST_SPACE, renderApp } from '../../test/renderApp';

vi.mock('../../lib/grace', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/grace')>();
  return { ...real, requestPardon: vi.fn().mockRejectedValue(new Error('not_enough_coins')), votePardon: vi.fn().mockResolvedValue('open') };
});
afterEach(() => vi.clearAllMocks());
const GRACE: grace.Grace = {
  leave: { this_month: 1, next_month: 1 }, bookedLeave: [], pause: null, support: null, recent: [],
  pardonable: [{ member_id: 'u2', first_name: 'Halimah', day: '2027-03-09' }], toReview: [],
};
const RULES: SpaceRules = {
  standard: 80, lockTime: '23:00:00', mustFails: true, reflectionMinutes: 5, notesDue: '09:00:00', buddyMinutes: 2,
  pledgeKobo: 500_000, pledgeHours: 72, leave: 1, pardon: true,
};
function open(changed: Partial<grace.Grace>) {
  const view = renderApp('/you/grace');
  view.queryClient.setQueryData(grace.graceKey(TEST_SPACE.id), { ...GRACE, ...changed });
  view.queryClient.setQueryData(spaceRulesKey(TEST_SPACE.id), RULES);
  return view;
}
const NO_PANEL = 'Your buddy Halimah missed Tue 9 Mar. There’s no pardon panel yet, so you can’t stand in for them. An admin can undo a missed day: ask one of them.';

describe('PARDON-NO-PANEL on Grace', () => {
  it('with no panel: no "Stand in" button, and plain words on what to do instead', async () => {
    open({ panelReady: false });
    expect(await screen.findByText(NO_PANEL)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Stand in for 10 coins' })).toBeNull();
    expect(screen.queryByText(/You can stand in for them/)).toBeNull();
    expect(screen.queryByText(/It costs 10 coins/)).toBeNull();
  });

  it("with a panel, or on a database that can't say: the button, as before", async () => {
    const first = open({ panelReady: true });
    expect(await screen.findByRole('button', { name: 'Stand in for 10 coins' })).toBeTruthy();
    first.unmount();
    open({ panelReady: null });
    expect(await screen.findByRole('button', { name: 'Stand in for 10 coins' })).toBeTruthy();
    expect(screen.queryByText(NO_PANEL)).toBeNull();
  });

  it('an error shows beside the button that caused it, not at the top', async () => {
    const user = userEvent.setup();
    open({ panelReady: true });
    const card = (await screen.findByText(/Your buddy Halimah missed/)).closest('div')!;
    await user.click(within(card).getByRole('button', { name: 'Stand in for 10 coins' }));
    await waitFor(() => expect(within(card).getByRole('alert')).toBeTruthy());
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});
