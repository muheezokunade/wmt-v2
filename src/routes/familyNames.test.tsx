// FAMILY-NAMES: families moved from the old app are stored as "Family Falah". Nobody should read "Family Falah family".
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { AdminMember } from '../lib/adminMembers';
import * as adminMembers from '../lib/adminMembers';
import * as families from '../lib/families';
import { standingsKey } from '../lib/seasons';
import { TEST_SPACE, renderApp } from '../test/renderApp';

vi.mock('../lib/adminMembers', async (original) => ({ ...await original<typeof import('../lib/adminMembers')>(), useAdminMembers: vi.fn(), useSupportPlan: vi.fn(() => ({ isLoading: false, data: null })) }));
vi.mock('../lib/families', async (original) => ({ ...await original<typeof import('../lib/families')>(), useFamiliesAdmin: vi.fn() }));

const member: AdminMember = {
  user_id: 'h', first_name: 'Halimah', gender: 'sister', email: 'h@example.test', role: 'member', membership_status: 'active',
  joined_at: '2026-05-04T09:00:00Z', time_zone: 'Africa/Lagos', family_id: 'f1', family_name: 'Family Falah', buddy_id: null, buddy_name: null,
  avg7: 88, missed7: 0, blocked: false, quiet_days: 0, xp: 0, coins: 0, streak: 6, leave_left: 1,
  subscription_status: 'active', trial_ends_at: null, current_period_end: '2027-01-14T09:00:00Z', grace_ends_at: null, pardon_reviewer: false, status: 'on_track',
};
const halimah = { userId: 'h', firstName: 'Halimah', gender: 'sister' as const };
vi.mocked(adminMembers.useAdminMembers).mockReturnValue({ data: [member], isPending: false, isError: false } as never);
vi.mocked(families.useFamiliesAdmin).mockReturnValue({ data: { families: [{ id: 'f1', name: 'Family Falah', members: [halimah], pairs: [] }, { id: 'f2', name: 'Ihsan family', members: [], pairs: [] }], unassigned: [] } } as never);
const asAdmin = { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] };
const read = () => document.body.textContent ?? '';

it('Families and Remove', async () => {
  renderApp('/admin/families', asAdmin);
  expect(await screen.findByRole('heading', { name: 'Falah' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Ihsan family' })).toBeTruthy(); // as it was
  await userEvent.setup().click(screen.getByRole('button', { name: 'Remove Halimah' }));
  expect(screen.getByRole('dialog', { name: 'Remove Halimah from Falah family?' })).toBeTruthy();
  expect(read()).not.toContain('Family Falah');
});

it('Members: the list, their panel, and either way of writing it in the search', async () => {
  renderApp('/admin/members', asAdmin);
  const user = userEvent.setup();
  for (const words of ['family falah', 'falah family']) {
    await user.clear(await screen.findByRole('searchbox'));
    await user.type(screen.getByRole('searchbox'), words);
    expect(screen.getByRole('button', { name: /Halimah/ })).toBeTruthy();
  }
  await user.click(screen.getByRole('button', { name: /Halimah/ }));
  expect(read()).toContain('Falah family');
  expect(read()).not.toContain('Family Falah');
});

it('a season: families by average', async () => {
  const view = renderApp('/community/seasons/s-now');
  view.queryClient.setQueryData(standingsKey('s-now'), {
    season: { id: 's-now', title: 'Ramadan push', rule: null, starts_on: '2026-12-01', ends_on: '2099-01-10', points_on_track: 10, points_finish: 200 }, days_left: 12,
    families: [{ id: 'f1', name: 'Family Falah', avg_points: 140, place: 1, members: 8 }], top_members: [], me: null,
  });
  expect(await screen.findByText('1st · Falah')).toBeTruthy();
});
