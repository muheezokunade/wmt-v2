import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as adminMembers from '../../lib/adminMembers';
import * as deactivate from '../../lib/deactivate';
import * as families from '../../lib/families';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// DEACTIVATE (Muheez, 22 Dec): an admin deactivates a member, and brings them back.
vi.mock('../../lib/adminMembers', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/adminMembers')>();
  return { ...real, useAdminMembers: vi.fn(), useSupportPlan: vi.fn(() => ({ isLoading: false, data: null })) };
});
vi.mock('../../lib/families', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/families')>();
  return { ...real, useFamiliesAdmin: vi.fn() };
});
vi.mock('../../lib/deactivate', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/deactivate')>();
  return { ...real, deactivateMember: vi.fn(), reactivateMember: vi.fn(), useDeactivation: vi.fn(), useCanDeactivate: vi.fn((_: string, role: string) => role === 'owner'), useInactiveSpaces: vi.fn(() => ({ isLoading: false, data: [] })) };
});

vi.mock('../../lib/recentPosts', async (importOriginal) => ({ ...await importOriginal<typeof import('../../lib/recentPosts')>(), useRecentPosts: vi.fn(() => ({ isError: false, data: { total: 0, sets: [] } })) }));

const base: adminMembers.AdminMember = {
  user_id: 'h', first_name: 'Halimah', gender: 'sister', email: 'h@example.test', role: 'member', membership_status: 'active',
  joined_at: '2026-05-04T09:00:00Z', time_zone: 'Africa/Lagos', family_id: 'f1', family_name: 'Ihsan', buddy_id: 'z', buddy_name: 'Zainab',
  avg7: 88, missed7: 0, blocked: false, quiet_days: 0, xp: 2140, coins: 38, streak: 6, leave_left: 1,
  subscription_status: 'active', trial_ends_at: null, current_period_end: '2027-01-14T09:00:00Z', grace_ends_at: null,
  pardon_reviewer: false, status: 'on_track',
};
const away = { ...base, user_id: 'r', first_name: 'Ruqayyah', membership_status: 'deactivated' as const, status: 'inactive' as const, family_id: null, family_name: null, buddy_id: null, buddy_name: null, subscription_status: 'paused' as const };
const members = (n: number) => Array.from({ length: n }, (_, i) => ({ userId: `m${i}`, firstName: `M${i}`, gender: 'sister' as const }));
function list(data: adminMembers.AdminMember[], inFamily = 9) {
  vi.mocked(adminMembers.useAdminMembers).mockReturnValue({ data, isPending: false, isError: false } as never);
  vi.mocked(families.useFamiliesAdmin).mockReturnValue({ data: { families: [{ id: 'f1', name: 'Ihsan', members: members(inFamily), pairs: [] }], unassigned: [] } } as never);
}
beforeEach(() => {
  list([base, away]);
  vi.mocked(deactivate.deactivateMember).mockResolvedValue();
  vi.mocked(deactivate.reactivateMember).mockResolvedValue();
  vi.mocked(deactivate.useDeactivation).mockReturnValue({ isLoading: false, isError: false, data: { reason: 'Asked for a break.', deactivated_at: '2027-03-11T10:00:00Z', family_id: 'f1', by: { first_name: 'Muheez' } } } as never);
});
afterEach(() => vi.clearAllMocks());
const as = (role: 'owner' | 'admin') => ({ spaces: [{ ...TEST_SPACE, role }] });

describe('DEACTIVATE: Admin › Members', () => {
  it('NAMED-DEACTIVATE: an admin the owner named sees the button for a member, not for another admin, and brings nobody back', async () => {
    vi.mocked(deactivate.useCanDeactivate).mockReturnValue(true);
    list([base, { ...base, user_id: 'ad', first_name: 'Maryam', role: 'admin' }, away]);
    const user = userEvent.setup();
    renderApp('/admin/members', as('admin'));
    await user.click(await screen.findByRole('button', { name: /Halimah/ }));
    expect(await screen.findByText(/The group’s owner can bring them back any time/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Deactivate Halimah' }));
    const sheet = await screen.findByRole('dialog');
    await user.type(within(sheet).getByLabelText('Why?'), 'Gone quiet since Friday.');
    await user.click(within(sheet).getByRole('button', { name: 'Deactivate' }));
    expect(deactivate.deactivateMember).toHaveBeenCalledWith(TEST_SPACE.id, 'h', 'Gone quiet since Friday.');
    await user.click(screen.getByRole('button', { name: /Maryam/ }));
    expect(screen.queryByRole('button', { name: 'Deactivate Maryam' })).toBeNull();
    vi.mocked(deactivate.useCanDeactivate).mockImplementation((_, role) => role === 'owner');
  });

  it('NAMED-DEACTIVATE: any other admin sees no button', async () => {
    const user = userEvent.setup();
    renderApp('/admin/members', as('admin'));
    await user.click(await screen.findByRole('button', { name: /Halimah/ }));
    expect(screen.queryByRole('button', { name: 'Deactivate Halimah' })).toBeNull();
  });

  it('OWNER-ONLY: an admin\'s search never matches an email, even typed in full; the owner\'s does', async () => {
    const user = userEvent.setup();
    const view = renderApp('/admin/members', as('admin'));
    const search = await screen.findByRole('searchbox', { name: 'Search members' });
    expect(search.getAttribute('placeholder')).toBe('Name or family');
    await user.type(search, 'h@example.test');
    expect(screen.queryByRole('button', { name: /Halimah/ })).toBeNull();
    view.unmount();
    renderApp('/admin/members', as('owner'));
    await user.type(await screen.findByRole('searchbox', { name: 'Search members' }), 'h@example.test');
    expect(await screen.findByRole('button', { name: /Halimah/ })).toBeTruthy();
  });

  it('says what happens and asks why, then deactivates', async () => {
    const user = userEvent.setup();
    renderApp('/admin/members', as('owner'));
    await user.click(await screen.findByRole('button', { name: /Halimah/ }));
    await user.click(screen.getByRole('button', { name: 'Deactivate Halimah' }));
    const sheet = screen.getByRole('dialog', { name: 'Deactivate Halimah?' });
    expect(sheet.textContent).toContain('Nothing is charged while Halimah is away');
    expect(sheet.textContent).toContain('Halimah leaves Ihsan, and Zainab is told only that their pair has ended.');
    const go = within(sheet).getByRole('button', { name: 'Deactivate' });
    expect(go.hasAttribute('disabled')).toBe(true);
    await user.type(within(sheet).getByLabelText('Why?'), 'Asked for a break until Ramadan');
    await user.click(go);
    expect(deactivate.deactivateMember).toHaveBeenCalledWith(TEST_SPACE.id, 'h', 'Asked for a break until Ramadan');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('explains a refusal and keeps the sheet open', async () => {
    const user = userEvent.setup();
    vi.mocked(deactivate.deactivateMember).mockRejectedValue(new Error('payment_in_progress'));
    renderApp('/admin/members', as('owner'));
    await user.click(await screen.findByRole('button', { name: /Halimah/ }));
    await user.click(screen.getByRole('button', { name: 'Deactivate Halimah' }));
    await user.type(screen.getByLabelText('Why?'), 'Asked for a break');
    await user.click(screen.getByRole('button', { name: 'Deactivate' }));
    expect((await screen.findByRole('alert')).textContent).toBe('A payment they started hasn’t arrived yet. Try again in an hour. If it’s a renewal by card, it can take until tomorrow.');
  });

  it('isn\'t offered to an admin at all (OWNER-ONLY), nor for yourself or the owner', async () => {
    const user = userEvent.setup();
    list([{ ...base, user_id: TEST_USER.id, first_name: 'Amina', role: 'admin' }, { ...base, user_id: 'o', first_name: 'Olu', role: 'owner' }, { ...base, user_id: 'k', first_name: 'Kareemah', role: 'admin' }]);
    const view = renderApp('/admin/members', as('admin'));
    for (const name of [/Amina/, /Olu/, /Kareemah/]) {
      await user.click(await screen.findByRole('button', { name }));
      expect(screen.queryByRole('button', { name: /^Deactivate/ })).toBeNull();
    }
    view.unmount();
    renderApp('/admin/members', as('owner'));
    await user.click(await screen.findByRole('button', { name: /Kareemah/ }));
    expect(screen.getByRole('button', { name: 'Deactivate Kareemah' })).toBeTruthy();
  });

  it('finds them under Inactive, says why, and brings them back into the old family', async () => {
    const user = userEvent.setup();
    renderApp('/admin/members', as('owner'));
    await user.click(await screen.findByRole('button', { name: 'Inactive 1' }));
    await user.click(screen.getByRole('button', { name: /Ruqayyah/ }));
    expect(screen.getByText('Away since 11 March 2027, by Muheez: “Asked for a break.”')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Reactivate Ruqayyah' }));
    const sheet = screen.getByRole('dialog', { name: 'Bring Ruqayyah back?' });
    expect(sheet.textContent).toContain('days count from tomorrow');
    expect(within(sheet).getByRole<HTMLInputElement>('checkbox', { name: 'Back into Ihsan (9 of 10)' }).checked).toBe(true);
    await user.click(within(sheet).getByRole('button', { name: 'Reactivate' }));
    expect(deactivate.reactivateMember).toHaveBeenCalledWith(TEST_SPACE.id, 'r', 'f1');
  });

  it('without the old family, says they come back with none and where to add them', async () => {
    const user = userEvent.setup();
    renderApp('/admin/members', as('owner'));
    await user.click(await screen.findByRole('button', { name: 'Inactive 1' }));
    await user.click(screen.getByRole('button', { name: /Ruqayyah/ }));
    await user.click(screen.getByRole('button', { name: 'Reactivate Ruqayyah' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Bring Ruqayyah back?' }));
    expect(sheet.getByText(/The old buddy pair doesn.t come back/)).toBeTruthy();
    await user.click(sheet.getByRole('checkbox'));
    expect(sheet.queryByText(/The old buddy pair/)).toBeNull();
    expect(sheet.getByText('Ruqayyah comes back with no family. Add them to one from Move family.')).toBeTruthy();
    await user.click(sheet.getByRole('button', { name: 'Reactivate' }));
    expect(deactivate.reactivateMember).toHaveBeenCalledWith(TEST_SPACE.id, 'r', null);
  });

  it('shows no 7-day average for someone who is away', async () => {
    const user = userEvent.setup();
    renderApp('/admin/members', as('owner'));
    await user.click(await screen.findByRole('button', { name: /Halimah/ }));
    expect(screen.getByText('7-DAY AVERAGE')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Inactive 1' }));
    await user.click(screen.getByRole('button', { name: /Ruqayyah/ }));
    expect(screen.queryByText('7-DAY AVERAGE')).toBeNull();
    expect(screen.queryByText(/missed days? in 7/)).toBeNull();
    expect(screen.getByText(/^Away since 11 March 2027/)).toBeTruthy();
  });

  it('doesn\'t offer the old family when it is full', async () => {
    const user = userEvent.setup();
    list([away], 10);
    renderApp('/admin/members', as('owner'));
    await user.click(await screen.findByRole('button', { name: 'Inactive 1' }));
    await user.click(screen.getByRole('button', { name: /Ruqayyah/ }));
    await user.click(screen.getByRole('button', { name: 'Reactivate Ruqayyah' }));
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByText(/Ihsan, the old family, is full now/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Reactivate' }));
    expect(deactivate.reactivateMember).toHaveBeenCalledWith(TEST_SPACE.id, 'r', null);
  });
});

describe('DEACTIVATE: what the member sees', () => {
  it('says the membership is inactive, not "open the invite link"', async () => {
    vi.mocked(deactivate.useInactiveSpaces).mockReturnValue({ isLoading: false, data: [{ id: 's', slug: 'wmt', name: 'We Move Tomorrow' }], refetch: vi.fn() } as never);
    renderApp('/today', { spaces: [] });
    expect(await screen.findByRole('heading', { name: 'Your membership is inactive' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Contact WMT' }).getAttribute('href')).toBe('/contact');
    expect(screen.getByRole('button', { name: 'Download my data' })).toBeTruthy();
    expect(screen.queryByText(/invite link/)).toBeNull();
  });

  it('still lets them delete their account', async () => {
    vi.mocked(deactivate.useInactiveSpaces).mockReturnValue({ isLoading: false, data: [{ id: 's', slug: 'wmt', name: 'We Move Tomorrow' }], refetch: vi.fn() } as never);
    renderApp('/you/delete', { spaces: [] });
    expect(await screen.findByLabelText('Type DELETE to confirm')).toBeTruthy();
    // They have no group open, so nothing is counted; the page still says all that goes.
    expect(screen.getByText('Every tick, review and plan')).toBeTruthy();
  });

  it('someone who was never in a group still gets the usual screen', async () => {
    vi.mocked(deactivate.useInactiveSpaces).mockReturnValue({ isLoading: false, data: [], refetch: vi.fn() } as never);
    renderApp('/today', { spaces: [] });
    expect(await screen.findByRole('heading', { name: "You're signed in" })).toBeTruthy();
  });
});
