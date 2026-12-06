import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as extensions from '../../lib/extensions';
import * as membership from '../../lib/membership';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/extensions', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/extensions')>();
  return { ...real, requestExtension: vi.fn().mockResolvedValue('req-1'), decideExtension: vi.fn().mockResolvedValue(undefined) };
});
afterEach(() => vi.clearAllMocks());

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const PLAN = { amount_kobo: 500000, currency: 'NGN', interval_months: 1, trial_days: 10 };
const request = (over: Partial<extensions.SpaceExtension> = {}): extensions.SpaceExtension => ({
  id: 'r1', user_id: 'u1', kind: 'donation', reason: 'Salary comes on Friday', deadline: inDays(1), status: 'pending',
  new_due_at: null, note: null, created_at: inDays(-0.1), decided_at: null, member: { first_name: 'Halimah', time_zone: 'Africa/Lagos' }, ...over,
});

describe('Ask for more time (D-20)', () => {
  it('a member in a renewal grace asks with a reason; then sees it is waiting for the owner', async () => {
    const user = userEvent.setup();
    const view = renderApp('/you/membership');
    view.queryClient.setQueryData(membership.membershipKey(TEST_SPACE.id, TEST_USER.id), {
      subscription: { id: 's1', status: 'past_due', trial_ends_at: null, current_period_end: inDays(-2), next_charge_at: inDays(1), grace_ends_at: inDays(3) },
      plan: PLAN, card: null, payments: [],
    });
    view.queryClient.setQueryData(extensions.myExtensionKey('s1'), null);
    await user.click(await screen.findByRole('button', { name: 'Ask for more time' }));
    const send = screen.getByRole('button', { name: 'Send request' });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    await user.type(screen.getByLabelText('Why do you need more time?'), 'My card was replaced');
    vi.mocked(extensions.requestExtension).mockImplementation(async () => {
      view.queryClient.setQueryData(extensions.myExtensionKey('s1'), request({ kind: 'renewal', deadline: inDays(3) }));
      return 'req-1';
    });
    await user.click(send);
    expect(extensions.requestExtension).toHaveBeenCalledWith('renewal', 's1', 'My card was replaced');
    expect(await screen.findByText('You asked for more time. The owner will answer before the deadline.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ask for more time' })).toBeNull();
  });

  it('shows an approved request with the owner\'s note, and the renewal\'s new due date', async () => {
    const view = renderApp('/you/membership');
    view.queryClient.setQueryData(membership.membershipKey(TEST_SPACE.id, TEST_USER.id), {
      subscription: { id: 's1', status: 'active', trial_ends_at: null, current_period_end: inDays(-2), next_charge_at: inDays(5) },
      plan: PLAN, card: null, payments: [],
    });
    view.queryClient.setQueryData(extensions.myExtensionKey('s1'),
      request({ kind: 'renewal', status: 'approved', new_due_at: inDays(5), note: 'Thank you for asking' }));
    expect(await screen.findByText(/More time given: now due .*“Thank you for asking”/)).toBeTruthy();
    // The period is over but the renewal was moved: the line says when it is due, not "Paid until" a past date.
    expect(screen.getByText(/Next payment due/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ask for more time' })).toBeTruthy();
  });

  it('a declined request says the deadline stands; past the deadline there is no button', async () => {
    const view = renderApp('/you/membership');
    view.queryClient.setQueryData(membership.membershipKey(TEST_SPACE.id, TEST_USER.id), {
      subscription: { id: 's1', status: 'past_due', trial_ends_at: null, current_period_end: inDays(-6), next_charge_at: null, grace_ends_at: inDays(-0.1) },
      plan: PLAN, card: null, payments: [],
    });
    view.queryClient.setQueryData(extensions.myExtensionKey('s1'), request({ kind: 'renewal', status: 'declined', deadline: inDays(-0.1), note: 'Please pay' }));
    expect(await screen.findByText(/declined\. Still due .*“Please pay”/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ask for more time' })).toBeNull();
  });
});

describe('Extensions for the owner (D-20)', () => {
  it('the owner approves with a new date and a note, or declines', async () => {
    const user = userEvent.setup();
    const view = renderApp('/admin/extensions', { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    view.queryClient.setQueryData(extensions.spaceExtensionsKey(TEST_SPACE.id), [request(), request({ id: 'r2', kind: 'renewal', member: { first_name: 'Tunde', time_zone: 'Africa/Lagos' } })]);
    const halimah = within(await screen.findByRole('region', { name: 'Halimah: Missed-day donation' }));
    expect(halimah.getByText('“Salary comes on Friday”')).toBeTruthy();
    const date = halimah.getByLabelText('New date') as HTMLInputElement;
    expect(date.min).toBe(date.value);
    await user.clear(date);
    await user.type(date, '2027-01-15');
    await user.type(halimah.getByLabelText('Note to Halimah (optional)'), 'Thank you');
    await user.click(halimah.getByRole('button', { name: 'Approve' }));
    expect(extensions.decideExtension).toHaveBeenCalledWith('r1', true, '2027-01-15', 'Thank you');
    const tunde = within(screen.getByRole('region', { name: 'Tunde: Membership renewal' }));
    await user.click(tunde.getByRole('button', { name: 'Decline' }));
    expect(extensions.decideExtension).toHaveBeenLastCalledWith('r2', false, expect.any(String), '');
  });

  it('an admin sees the requests but cannot decide', async () => {
    const view = renderApp('/admin/extensions', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(extensions.spaceExtensionsKey(TEST_SPACE.id), [request()]);
    expect(await screen.findByText('Halimah asks for more time')).toBeTruthy();
    expect(screen.getByText('Only the Space owner can decide.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });
});
