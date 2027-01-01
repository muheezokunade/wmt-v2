import { act, fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { adminActionRequestsKey } from '../../lib/actionRequests';
import { adminMembersKey } from '../../lib/adminMembers';
import { adminPauseRequestsKey } from '../../lib/pauseRequests';
import { TEST_SPACE, renderApp } from '../../test/renderApp';

// A slow line (#830, 24 Dec): every read is still on its way.
vi.mock('../../lib/supabase', async (importOriginal) => {
  const never: unknown = new Proxy(() => never, { get: (_, key) => (key === 'then' ? () => undefined : never) });
  return { ...(await importOriginal<typeof import('../../lib/supabase')>()), supabase: () => never };
});

describe('Requests on a slow line', () => {
  const ADMIN = { spaces: [{ ...TEST_SPACE, role: 'admin' as const }] };

  it('Requests shows nobody to approve until both lists are here, so an older one cannot come in above', async () => {
    const view = renderApp('/admin/requests', ADMIN);
    const history = { pauses: [], partial_pauses: 0, leave_days: 0, pardons: 0, missed_days: 0 };
    const asks = (id: string, first_name: string, created_at: string) => ({
      id, status: 'waiting', start_day: '2027-03-11', end_day: '2027-03-12', effective_from: null, all_actions: true, reason: 'Travelling',
      note: null, photo_file_id: null, created_at, decided_at: null, by_admin: false, member: { id, first_name, time_zone: null },
      family: null, actions: [], overdue: [], history,
    });
    expect(await screen.findByText('Loading requests')).toBeTruthy();
    view.queryClient.setQueryData(adminPauseRequestsKey(TEST_SPACE.id), [asks('p1', 'Amina', '2027-03-10T09:00:00Z')]);
    await new Promise((done) => setTimeout(done, 50));
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Pause a member' })).toBeNull();
    expect(screen.queryByLabelText('Find a member')).toBeNull();
    view.queryClient.setQueryData(adminActionRequestsKey(TEST_SPACE.id), []);
    expect(await screen.findByRole('button', { name: 'Approve' })).toBeTruthy();
    expect(screen.getByLabelText('Find a member')).toBeTruthy();
  });

  it('FIND-MEMBER-UI-3: members still loading, or not loaded, never read as nobody by that name', async () => {
    const view = renderApp('/admin/requests', ADMIN);
    await screen.findByText('Loading requests');
    act(() => {
      view.queryClient.setQueryData(adminPauseRequestsKey(TEST_SPACE.id), []);
      view.queryClient.setQueryData(adminActionRequestsKey(TEST_SPACE.id), []);
    });
    fireEvent.change(await screen.findByLabelText('Find a member', {}, { timeout: 5000 }), { target: { value: 'ais' } });
    expect(screen.getByText('Loading the members…')).toBeTruthy();
    act(() => view.queryClient.getQueryCache().find({ queryKey: adminMembersKey(TEST_SPACE.id) })!.setState({ status: 'error', error: new Error('no answer'), fetchStatus: 'idle' }));
    expect(await screen.findByText(/We couldn't load the members/)).toBeTruthy();
    expect(screen.queryByText(/Nobody by that name/)).toBeNull();
  });

  it('"Try again" on one list keeps the other, and what was typed', async () => {
    const view = renderApp('/admin/requests', ADMIN);
    const lists = view.queryClient.getQueryCache();
    await screen.findByText('Loading requests');
    act(() => {
      view.queryClient.setQueryData(adminPauseRequestsKey(TEST_SPACE.id), []);
      lists.find({ queryKey: adminActionRequestsKey(TEST_SPACE.id) })!.setState({ status: 'error', error: new Error('no answer'), fetchStatus: 'idle' });
    });
    // A busy CI runner can take more than the default second to draw the form (#968, 27 Dec): wait up to 5.
    const why = await screen.findByLabelText<HTMLTextAreaElement>(/^Reason/, {}, { timeout: 5000 });
    fireEvent.change(why, { target: { value: 'In hospital' } });
    act(() => { lists.find({ queryKey: adminActionRequestsKey(TEST_SPACE.id) })!.setState({ status: 'pending', error: null, fetchStatus: 'fetching' }); });
    await act(async () => { await new Promise((drawn) => setTimeout(drawn, 50)); });
    expect(screen.getByLabelText<HTMLTextAreaElement>(/^Reason/).value).toBe('In hospital');
  });
});
