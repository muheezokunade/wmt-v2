import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as push from '../../lib/push';
import * as you from '../../lib/you';
import { TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/push', () => ({ pushState: vi.fn(), turnOnPush: vi.fn(), turnOffPush: vi.fn() }));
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
    expect(await screen.findByText("Notifications aren't switched on for this version of WMT yet.")).toBeTruthy();
  });
});
