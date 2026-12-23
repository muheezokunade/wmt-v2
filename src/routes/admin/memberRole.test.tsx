import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as adminMembers from '../../lib/adminMembers';
import * as roles from '../../lib/memberRole';
import { TEST_SPACE, renderApp } from '../../test/renderApp';

// ADMIN-ROLE (admin gap 2, 22 Dec): the owner changes a member's role, and reads first what it does.
vi.mock('../../lib/adminMembers', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/adminMembers')>();
  return { ...real, useAdminMembers: vi.fn(), useSupportPlan: vi.fn(() => ({ isLoading: false, data: null })) };
});
vi.mock('../../lib/memberRole', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/memberRole')>();
  return { ...real, setMemberRole: vi.fn() };
});

const base: adminMembers.AdminMember = {
  user_id: 'h', first_name: 'Halimah', gender: 'sister', email: 'h@example.test', role: 'member', membership_status: 'active',
  joined_at: '2026-05-04T09:00:00Z', time_zone: 'Africa/Lagos', family_id: null, family_name: null, buddy_id: null, buddy_name: null,
  avg7: 88, missed7: 0, blocked: false, quiet_days: 0, xp: 2140, coins: 38, streak: 6, leave_left: 1,
  subscription_status: 'active', trial_ends_at: null, current_period_end: '2027-01-14T09:00:00Z', grace_ends_at: null,
  pardon_reviewer: false, status: 'on_track',
};
beforeEach(() => {
  vi.mocked(adminMembers.useAdminMembers).mockReturnValue({
    data: [base, { ...base, user_id: 'o', first_name: 'Olu', role: 'owner', subscription_status: null }, { ...base, user_id: 'k', first_name: 'Kareem', role: 'admin', subscription_status: 'ended' }],
    isPending: false, isError: false,
  } as never);
  vi.mocked(roles.setMemberRole).mockResolvedValue();
});
afterEach(() => vi.clearAllMocks());
const as = (role: 'owner' | 'admin') => ({ spaces: [{ ...TEST_SPACE, role }] });

describe('ADMIN-ROLE: change a member\'s role on Admin › Members', () => {
  it('the owner reads what it does, then makes a paying member an admin', async () => {
    const user = userEvent.setup();
    renderApp('/admin/members', as('owner'));
    await user.click(await screen.findByRole('button', { name: /Halimah/ }));
    const pick = screen.getByLabelText('Change role (now Member)');
    expect(within(pick).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose a role', 'Moderator', 'Admin']);
    await user.selectOptions(pick, 'admin');
    await user.click(screen.getByRole('button', { name: 'Change' }));
    const sheet = screen.getByRole('dialog', { name: 'Make Halimah an admin?' });
    expect(sheet.textContent).toContain('the membership ends now. Time already paid for isn’t given back');
    expect(roles.setMemberRole).not.toHaveBeenCalled();
    await user.click(within(sheet).getByRole('button', { name: 'Make admin' }));
    expect(roles.setMemberRole).toHaveBeenCalledWith(TEST_SPACE.id, 'h', 'admin');
    expect(await screen.findByText('Halimah is now an admin.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says an admin\'s fee doesn\'t restart by itself, and explains a refusal', async () => {
    const user = userEvent.setup();
    vi.mocked(roles.setMemberRole).mockRejectedValue(new Error('not_a_member'));
    renderApp('/admin/members', as('owner'));
    await user.click(await screen.findByRole('button', { name: /Kareem/ }));
    await user.selectOptions(screen.getByLabelText('Change role (now Admin)'), 'member');
    await user.click(screen.getByRole('button', { name: 'Change' }));
    const sheet = screen.getByRole('dialog', { name: 'Make Kareem a member?' });
    expect(sheet.textContent).toContain('The fee doesn’t restart by itself');
    await user.click(within(sheet).getByRole('button', { name: 'Make member' }));
    expect((await within(sheet).findByRole('alert')).textContent).toBe('That member is no longer in this group.');
    await user.click(within(sheet).getByRole('button', { name: 'Keep as admin' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('nobody changes the owner\'s role, and an admin only sees roles', async () => {
    const user = userEvent.setup();
    const owner = renderApp('/admin/members', as('owner'));
    await user.click(await screen.findByRole('button', { name: /Olu/ }));
    expect(screen.queryByLabelText(/Change role/)).toBeNull();
    owner.unmount();
    renderApp('/admin/members', as('admin'));
    await user.click(await screen.findByRole('button', { name: /Halimah/ }));
    expect(screen.getByText('Role')).toBeTruthy();
    expect(screen.queryByLabelText(/Change role/)).toBeNull();
  });
});
