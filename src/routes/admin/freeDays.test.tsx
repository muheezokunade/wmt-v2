import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as free from '../../lib/freeDays';
import * as you from '../../lib/you';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/freeDays', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/freeDays')>();
  return { ...real, addFreeDay: vi.fn().mockResolvedValue(undefined), removeFreeDay: vi.fn().mockRejectedValue(new Error('day_passed')) };
});
vi.mock('../../lib/you', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/you')>();
  return { ...real, setMyTimeZone: vi.fn() };
});
afterEach(() => vi.clearAllMocks());

const ahead = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

describe('Free days (D-12)', () => {
  it('is for the owner only (OWNER-ONLY, 800000)', async () => {
    const member = renderApp('/admin/free-days');
    expect(await screen.findByText('Only the group owner can change free days.')).toBeTruthy();
    member.unmount();
    renderApp('/admin/free-days', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    expect(await screen.findByText('Only the group owner can change free days.')).toBeTruthy();
  });

  it('lets the owner add a free day and says why one can’t be removed', async () => {
    const user = userEvent.setup();
    const view = renderApp('/admin/free-days', { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    view.queryClient.setQueryData(free.freeDaysKey(TEST_SPACE.id), [{ day: ahead(10), reason: 'Eid al-Fitr', created_at: '' }]);
    expect(await screen.findByText('Eid al-Fitr')).toBeTruthy();
    const day = ahead(20);
    await user.type(screen.getByLabelText('Day'), day);
    await user.type(screen.getByLabelText('Why'), 'National holiday');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(free.addFreeDay).toHaveBeenCalledWith(TEST_SPACE.id, day, 'National holiday'));
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText(/That day has already started/)).toBeTruthy();
  });
});

describe('Time zone in Settings (D-12, DEC-19)', () => {
  const profile: you.Profile = {
    id: TEST_USER.id, first_name: 'Amina', gender: 'sister', time_zone: 'Africa/Lagos', family_visibility_at: null,
    deletion_requested_at: null, created_at: '2026-11-03T09:00:00Z',
  };

  it('changes the zone from the next day', async () => {
    const user = userEvent.setup();
    vi.mocked(you.setMyTimeZone).mockResolvedValue('2027-03-12');
    const view = renderApp('/you/settings');
    view.queryClient.setQueryData(you.profileKey(TEST_USER.id), profile);
    const select = await screen.findByLabelText('Your time zone');
    expect((select as HTMLSelectElement).value).toBe('Africa/Lagos');
    expect((screen.getByRole('button', { name: 'Change time zone' }) as HTMLButtonElement).disabled).toBe(true);
    await user.selectOptions(select, 'Europe/London');
    await user.click(screen.getByRole('button', { name: 'Change time zone' }));
    await waitFor(() => expect(you.setMyTimeZone).toHaveBeenCalledWith('Europe/London'));
    expect(await screen.findByText('Your time zone changes on Fri 12 Mar.')).toBeTruthy();
  });

  it('shows a change that is waiting, and the 30-day rule', async () => {
    const user = userEvent.setup();
    vi.mocked(you.setMyTimeZone).mockRejectedValue(new Error('too_soon'));
    const view = renderApp('/you/settings');
    view.queryClient.setQueryData(you.profileKey(TEST_USER.id), {
      ...profile, time_zone_next: 'Europe/London', time_zone_from: '2027-03-12', time_zone_changed_at: '2027-03-11T10:00:00Z',
    });
    expect(await screen.findByText('Changes from Lagos to London on Fri 12 Mar.')).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Your time zone'), 'Asia/Dubai');
    await user.click(screen.getByRole('button', { name: 'Change time zone' }));
    expect(await screen.findByText(/You can change it again from Sat 10 Apr/)).toBeTruthy();
  });
});
