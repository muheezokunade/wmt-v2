import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as mfa from '../lib/auth/mfa';
import { problemsKey, type ProblemReport } from '../lib/problems';
import { TEST_SPACE, renderApp } from '../test/renderApp';

// F-10 (#263): owners and admins pass an authenticator app code before admin pages. The setup file
// mocks src/lib/auth/mfa as already passed (aal2); each test here sets what it needs.
const report: ProblemReport = {
  id: 'p1', user_id: 'u1', message: 'Fajr did not stay ticked.', screen: '/today', app_version: 'abc1234',
  created_at: '2027-03-01T08:00:00Z', handled_at: null, member: { first_name: 'Hafsa' },
};
function open(role: 'owner' | 'admin' | 'member') {
  const view = renderApp('/admin/problems', { spaces: [{ ...TEST_SPACE, role }] });
  view.queryClient.setQueryData(problemsKey(TEST_SPACE.id), [report]);
  return view;
}
afterEach(() => vi.clearAllMocks());

describe('Admin pages ask owners and admins for a second step (F-10)', () => {
  it('an owner with one sign-in step sets up an authenticator app before the page opens', async () => {
    const user = userEvent.setup();
    vi.mocked(mfa.assuranceLevel).mockResolvedValue('aal1');
    vi.mocked(mfa.verifiedTotpFactor).mockResolvedValue(null);
    vi.mocked(mfa.startTotpSetup).mockResolvedValue({ factorId: 'factor-1', qrCode: 'data:image/svg+xml;utf8,<svg/>', secret: 'JBSWY3DPEHPK3PXP' });
    open('owner');
    expect(await screen.findByRole('heading', { name: 'Set up two-step sign-in' })).toBeTruthy();
    expect(screen.queryByText('Fajr did not stay ticked.')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Set up an authenticator app' }));
    expect(await screen.findByRole('img', { name: 'QR code for your authenticator app' })).toBeTruthy();
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeTruthy();
    await user.type(screen.getByLabelText('6-digit code from the app'), '123456');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(mfa.verifyTotp).toHaveBeenCalledWith('factor-1', '123456'));
    expect(await screen.findByText('Fajr did not stay ticked.')).toBeTruthy();
  });

  it('LAUNCH-EVENING: the moderation queue asks an owner for it too, not "available to moderators"', async () => {
    vi.mocked(mfa.assuranceLevel).mockResolvedValue('aal1');
    vi.mocked(mfa.verifiedTotpFactor).mockResolvedValue('factor-2');
    renderApp('/community/moderation', { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    expect(await screen.findByRole('heading', { name: 'Two-step sign-in' })).toBeTruthy();
  });

  it('an admin who set it up enters a code; a wrong code is refused and the page stays closed', async () => {
    const user = userEvent.setup();
    vi.mocked(mfa.assuranceLevel).mockResolvedValue('aal1');
    vi.mocked(mfa.verifiedTotpFactor).mockResolvedValue('factor-2');
    vi.mocked(mfa.verifyTotp).mockRejectedValueOnce(new mfa.MfaError('invalid code')).mockResolvedValueOnce(undefined);
    open('admin');
    expect(await screen.findByRole('heading', { name: 'Two-step sign-in' })).toBeTruthy();
    expect(mfa.startTotpSetup).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('6-digit code from the app'), '000000');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText(/That code didn't work/)).toBeTruthy();
    expect(screen.queryByText('Fajr did not stay ticked.')).toBeNull();
    await user.clear(screen.getByLabelText('6-digit code from the app'));
    await user.type(screen.getByLabelText('6-digit code from the app'), '654321');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('Fajr did not stay ticked.')).toBeTruthy();
    expect(mfa.verifyTotp).toHaveBeenLastCalledWith('factor-2', '654321');
  });

  it('an owner who already passed the second step goes straight in', async () => {
    vi.mocked(mfa.assuranceLevel).mockResolvedValue('aal2');
    open('owner');
    expect(await screen.findByText('Fajr did not stay ticked.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /two-step sign-in/i })).toBeNull();
  });

  it('a member is not asked (the page itself says it is for owners and admins)', async () => {
    open('member');
    expect(await screen.findByText('Only the group owner and admins can read problem reports.')).toBeTruthy();
    expect(mfa.assuranceLevel).not.toHaveBeenCalled();
  });

  it('a failed check says so and offers to try again, without opening the page', async () => {
    const user = userEvent.setup();
    vi.mocked(mfa.assuranceLevel).mockRejectedValueOnce(new Error('Failed to fetch')).mockResolvedValueOnce('aal2');
    open('admin');
    expect(await screen.findByText(/Couldn't check your two-step sign-in/)).toBeTruthy();
    expect(screen.queryByText('Fajr did not stay ticked.')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Fajr did not stay ticked.')).toBeTruthy();
  });
});
