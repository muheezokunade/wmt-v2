import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as push from '../../lib/push';
import * as you from '../../lib/you';
import { TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/push', () => ({
  pushState: vi.fn(), turnOnPush: vi.fn(), turnOffPush: vi.fn(), sendTestPush: vi.fn(), testPushAvailable: vi.fn(() => true),
}));
afterEach(() => vi.clearAllMocks());

const PROFILE: you.Profile = {
  id: TEST_USER.id, first_name: 'Amina', gender: 'sister', time_zone: 'Africa/Lagos', family_visibility_at: null,
  deletion_requested_at: null, created_at: '2026-11-03T09:00:00Z',
};
function open() {
  const view = renderApp('/you/settings');
  view.queryClient.setQueryData(you.profileKey(TEST_USER.id), PROFILE);
  return view;
}

describe('Notifications in Settings (D-08)', () => {
  it('turns push on for this device', async () => {
    const user = userEvent.setup();
    vi.mocked(push.pushState).mockResolvedValue('off');
    vi.mocked(push.turnOnPush).mockResolvedValue('on');
    open();
    // The settings screen loads several queries first; give it longer than the 1 s default under a full run.
    const toggle = await screen.findByRole('switch', { name: /Notifications on this device/ }, { timeout: 3000 });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    await user.click(toggle);
    await waitFor(() => expect(push.turnOnPush).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('switch', { name: /Notifications on this device/ }).getAttribute('aria-checked')).toBe('true'), { timeout: 3000 });
  });

  it('on an iPhone browser tab, explains adding WMT to the Home Screen first', async () => {
    vi.mocked(push.pushState).mockResolvedValue('needs-install');
    open();
    expect(await screen.findByText(/On iPhone, add WMT to your Home Screen first/)).toBeTruthy();
    expect(screen.queryByRole('switch', { name: /Notifications/ })).toBeNull();
  });

  it('says when this version has no notifications yet', async () => {
    vi.mocked(push.pushState).mockResolvedValue('not-configured');
    open();
    expect(await screen.findByText('Reminders are coming soon.')).toBeTruthy();
    // N-10: no switch that looks on under it.
    expect(screen.queryByRole('switch', { name: /Your buddy and family/ })).toBeNull();
  });

  it('sends a test notification to this member\'s devices and says how many took it', async () => {
    const user = userEvent.setup();
    vi.mocked(push.pushState).mockResolvedValue('on');
    vi.mocked(push.sendTestPush).mockResolvedValue({ sent: 2, devices: 2 });
    open();
    const button = await screen.findByRole('button', { name: 'Send a test' }, { timeout: 3000 });
    await user.click(button);
    await waitFor(() => expect(push.sendTestPush).toHaveBeenCalledWith(expect.any(String)));
    expect(await screen.findByText(/Sent to 2 devices\. It should arrive in a few seconds/)).toBeTruthy();
  });

  it('explains when no device took the test, or the hourly limit is reached', async () => {
    const user = userEvent.setup();
    vi.mocked(push.pushState).mockResolvedValue('on');
    vi.mocked(push.sendTestPush).mockResolvedValueOnce({ error: 'no_device' }).mockResolvedValueOnce({ error: 'slow_down' });
    open();
    const button = await screen.findByRole('button', { name: 'Send a test' }, { timeout: 3000 });
    await user.click(button);
    expect(await screen.findByText(/No device has notifications on yet/)).toBeTruthy();
    await user.click(button);
    expect(await screen.findByText(/You've sent 3 tests this hour/)).toBeTruthy();
  });

  it('offers no test while notifications are off on this device, or when this version can\'t send one', async () => {
    vi.mocked(push.pushState).mockResolvedValue('off');
    const view = open();
    await screen.findByRole('switch', { name: /Notifications on this device/ }, { timeout: 3000 });
    expect(screen.queryByRole('button', { name: 'Send a test' })).toBeNull();
    view.unmount();
    vi.mocked(push.pushState).mockResolvedValue('on');
    vi.mocked(push.testPushAvailable).mockReturnValue(false);
    open();
    await screen.findByRole('switch', { name: /Notifications on this device/ }, { timeout: 3000 });
    expect(screen.queryByRole('button', { name: 'Send a test' })).toBeNull();
  });
});
