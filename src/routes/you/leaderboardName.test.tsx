// LEADERBOARD (24 Dec): Settings says what the whole group sees, and holds the one choice a member has about it.
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import * as seasons from '../../lib/seasons';
import * as you from '../../lib/you';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/seasons', async (importOriginal) => ({ ...await importOriginal<typeof import('../../lib/seasons')>(), setLeaderboardHidden: vi.fn(async () => undefined) }));
afterEach(() => vi.clearAllMocks());

const PROFILE = {
  id: TEST_USER.id, first_name: 'Aisha', gender: 'sister', time_zone: 'Africa/Lagos', adult_confirmed_at: '2026-11-03T09:00:00Z',
  family_visibility_at: null, deletion_requested_at: null, created_at: '2026-11-03T09:00:00Z',
} as unknown as you.Profile;

it('says who sees what, and turning the name off says who still sees it', async () => {
  const view = renderApp('/you/settings', { spaces: [TEST_SPACE] });
  view.queryClient.setQueryData(you.profileKey(TEST_USER.id), PROFILE);
  view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], null);
  view.queryClient.setQueryData(seasons.leaderboardKey(TEST_USER.id), false);
  expect(await screen.findByText(/Once a day has closed, everyone in your group sees your name with your % for it/)).toBeTruthy();
  expect(screen.getByText(/While a day is open, members see no names\. Your group’s owner and admins do\./)).toBeTruthy();
  expect(screen.getByText('Off: members see a letter, like “Member A”, instead of your name. Your group’s owner and admins still see it.')).toBeTruthy();
  const name = screen.getByRole('switch', { name: /Show my name on leaderboards/ });
  await userEvent.click(name);
  await waitFor(() => expect(seasons.setLeaderboardHidden).toHaveBeenCalledWith(TEST_USER.id, true));
  expect(await screen.findByText('Members see a letter instead of your name.')).toBeTruthy();
});
