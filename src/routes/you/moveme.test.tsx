import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as move from '../../lib/move';
import * as you from '../../lib/you';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/move', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/move')>();
  return { ...real, moveMeOpen: vi.fn(), moveState: vi.fn(), requestMove: vi.fn() };
});

afterEach(() => vi.clearAllMocks());
beforeEach(() => vi.mocked(move.moveMeOpen).mockResolvedValue(true));

const PROFILE = {
  id: TEST_USER.id, first_name: 'Aisha', gender: 'sister', time_zone: 'Africa/Lagos', adult_confirmed_at: '2026-11-03T09:00:00Z',
  family_visibility_at: null, deletion_requested_at: null, created_at: '2026-11-03T09:00:00Z',
} as unknown as you.Profile;

function open(spaces = [TEST_SPACE]) {
  const view = renderApp('/you/settings', { spaces });
  view.queryClient.setQueryData(you.profileKey(TEST_USER.id), PROFILE);
  view.queryClient.setQueryData(['my-family', (spaces[0] ?? TEST_SPACE).id, TEST_USER.id], null);
  return view;
}

describe('MG-04: Bring your history with you (You → Settings)', () => {
  it('offers the move to a WMT member still on the old app, and queues it in one tap', async () => {
    vi.mocked(move.moveState).mockResolvedValue({ status: 'none', readOnlyAt: null });
    vi.mocked(move.requestMove).mockResolvedValue('queued');
    open();
    const button = await screen.findByRole('button', { name: 'Bring my history' });
    await userEvent.click(button);
    expect(move.requestMove).toHaveBeenCalledWith(TEST_SPACE.id);
    expect(await screen.findByText(/Bringing your history…/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Bring my history' })).toBeNull();
  });

  it('tells a moved member her history is here, with no button', async () => {
    vi.mocked(move.moveState).mockResolvedValue({ status: 'moved', readOnlyAt: '2027-01-25T10:00:00Z' });
    open();
    expect(await screen.findByText('Your history is here. You tick here only now.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Bring my history' })).toBeNull();
  });

  it('N-91: never names the old app, an old account or a new app, in any state', async () => {
    for (const status of ['none', 'queued', 'moving', 'moved', 'kept_on_old_app', 'no_old_account'] as const) {
      vi.mocked(move.moveState).mockResolvedValue({ status, readOnlyAt: null });
      const view = open();
      const card = (await screen.findByRole('heading', { name: /history/i })).closest('section')!;
      expect(card.textContent, status).not.toMatch(/old app|old account|new app|read-only/i);
      view.unmount();
    }
  });

  it('keeps a member whose totals did not match on the old app, and says so', async () => {
    vi.mocked(move.moveState).mockResolvedValue({ status: 'kept_on_old_app', readOnlyAt: null });
    open();
    expect(await screen.findByText(/We couldn't bring your history yet, so nothing has changed/)).toBeTruthy();
  });

  it('MG-04: no button while move_me is off', async () => {
    vi.mocked(move.moveMeOpen).mockResolvedValue(false);
    vi.mocked(move.moveState).mockResolvedValue({ status: 'none', readOnlyAt: null });
    open();
    await waitFor(() => expect(move.moveMeOpen).toHaveBeenCalledWith(TEST_SPACE.id));
    await waitFor(() => expect(screen.getByRole('heading', { name: /Something not working/ })).toBeTruthy());
    expect(screen.queryByRole('heading', { name: /history/i })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bring my history' })).toBeNull();
    expect(move.moveState).not.toHaveBeenCalled();
  });

  it('is not shown in a Space that never had an old app', async () => {
    vi.mocked(move.moveState).mockResolvedValue({ status: 'none', readOnlyAt: null });
    open([{ ...TEST_SPACE, id: 'space-other', slug: 'ibadan-brothers', name: 'Ibadan Brothers' }]);
    await waitFor(() => expect(screen.getByRole('heading', { name: /Something not working/ })).toBeTruthy());
    expect(screen.queryByRole('heading', { name: /history/i })).toBeNull();
    expect(move.moveState).not.toHaveBeenCalled();
  });
});

