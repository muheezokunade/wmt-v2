import { act, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { adminActionRequestsKey } from '../lib/actionRequests';
import { missItemsKey, type MissItem } from '../lib/missed';
import { adminPauseRequestsKey } from '../lib/pauseRequests';
import { myDayKey, type MyDay } from '../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../test/renderApp';

// A slow line (#830, 24 Dec): every read is still on its way. What can be tapped waits for what will sit above it, or keeps
// the space for it, so nothing moves from under a finger.
vi.mock('../lib/supabase', async (importOriginal) => {
  const never: unknown = new Proxy(() => never, { get: (_, key) => (key === 'then' ? () => undefined : never) });
  return { ...(await importOriginal<typeof import('../lib/supabase')>()), supabase: () => never };
});

const DAY: MyDay = {
  day: '2027-03-10', now: '2027-03-10T12:00:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [{ id: 't1', title: 'Walk', anchor: 'evening', at_time: null, must: false, goal_id: 'g1', pillar: 'health', done: false }],
  result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 },
  family: null, has_goals: true, plan_month: null,
};

describe('while the reads are on their way', () => {
  it('Comeback mode shows Start with its list, not before', async () => {
    const view = renderApp('/you/grace/comeback');
    expect(await screen.findByRole('heading', { name: 'Focus on' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start comeback mode' })).toBeNull();
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), DAY);
    expect(await screen.findByRole('button', { name: 'Walk' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start comeback mode' })).toBeTruthy();
  });

  it('Plan the month shows "Add a new goal" under the goals, not before them', async () => {
    renderApp('/goals/plan');
    expect(await screen.findByRole('heading', { name: /^Your .* goals$/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Add a new goal/ })).toBeNull();
  });

  it('Membership shows Card and Payments with the price, not before', async () => {
    renderApp('/you/membership');
    expect(await screen.findByText(/^MEMBERSHIP/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Card' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Payments' })).toBeNull();
  });

  it('Today keeps the space for "I slept off" on a missed day', async () => {
    const view = renderApp('/today');
    const owed: MissItem = {
      id: 'i1', space_id: TEST_SPACE.id, owner_id: TEST_USER.id, member_id: TEST_USER.id, day: '2027-03-09', kind: 'reflection_note',
      due_at: '2027-03-10T08:00:00Z', min_seconds: 300, amount_kobo: null, status: 'open', note: null, submitted_at: null,
      member: { first_name: 'Amina', gender: 'sister' },
    };
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), DAY);
    view.queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), [owed]);
    const space = await screen.findByText('I slept off');
    expect((space.closest('button') as HTMLButtonElement).disabled).toBe(true);
    // Not there for a screen reader, or to tap, until we know.
    expect(screen.queryByRole('button', { name: 'I slept off' })).toBeNull();
  });

  it('Community shows its filters with the pinned announcement, not before', async () => {
    const view = renderApp('/community');
    expect(await screen.findByText('Loading posts')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Wins' })).toBeNull();
    const news = view.queryClient.getQueryCache().getAll().find((q) => q.queryKey[0] === 'community' && q.queryKey[3] === 'announcement');
    view.queryClient.setQueryData(news!.queryKey, { posts: [], pages: 1 });
    expect(await screen.findByRole('button', { name: 'Wins' })).toBeTruthy();
  });

  /** An answer that failed once, then is asked for again: what "Try again" and a reaction do. */
  const askAgain = async (view: ReturnType<typeof renderApp>, wanted: (key: readonly unknown[]) => boolean, visible: () => void) => {
    const read = view.queryClient.getQueryCache().getAll().find((q) => wanted(q.queryKey))!;
    act(() => read.setState({ status: 'error', error: new Error('no answer'), fetchStatus: 'idle', fetchFailureCount: 1 }));
    await waitFor(visible);
    act(() => read.setState({ status: 'pending', error: null, fetchStatus: 'fetching', fetchFailureCount: 0 }));
    await act(async () => { await new Promise((drawn) => setTimeout(drawn, 50)); });
    visible();
  };

  it('Community keeps its posts when the announcement is asked for again', async () => {
    const view = renderApp('/community');
    await screen.findByText('Loading posts');
    await askAgain(view, (key) => key[0] === 'community' && key[3] === 'announcement', () => { screen.getByRole('button', { name: 'Wins' }); });
  });

  it('Community waits 2 seconds for the announcement, no more', async () => {
    renderApp('/community');
    await screen.findByText('Loading posts');
    expect(screen.queryByRole('button', { name: 'Wins' })).toBeNull();
    expect(await screen.findByRole('button', { name: 'Wins' }, { timeout: 2600 })).toBeTruthy();
  });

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
    expect(screen.queryByLabelText('Member')).toBeNull();
    view.queryClient.setQueryData(adminActionRequestsKey(TEST_SPACE.id), []);
    expect(await screen.findByRole('button', { name: 'Approve' })).toBeTruthy();
    expect(screen.getByLabelText('Member')).toBeTruthy();
  });

  it('Families shows "New family" with the members above it, not before', async () => {
    const view = renderApp('/admin/families', ADMIN);
    expect(await screen.findByRole('heading', { name: 'Families' })).toBeTruthy();
    expect(screen.queryByLabelText('New family')).toBeNull();
    view.queryClient.setQueryData(['families-admin', TEST_SPACE.id], { families: [], unassigned: [] });
    expect(await screen.findByLabelText('New family')).toBeTruthy();
  });

  it('Admin shows its pages once what waits above them is counted', async () => {
    renderApp('/admin', ADMIN);
    expect(await screen.findByText("Counting what's waiting")).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'People' })).toBeNull();
  });

  it('Admin keeps its pages when one count is asked for again', async () => {
    const view = renderApp('/admin', ADMIN);
    await screen.findByText("Counting what's waiting");
    const counts = view.queryClient.getQueryCache().getAll().filter((q) => q.state.fetchStatus === 'fetching');
    act(() => { for (const q of counts) q.setState({ fetchFailureCount: 1 }); });
    await screen.findByRole('heading', { name: 'People' });
    act(() => { for (const q of counts) q.setState({ fetchFailureCount: 0 }); });
    await act(async () => { await new Promise((drawn) => setTimeout(drawn, 50)); });
    expect(screen.getByRole('heading', { name: 'People' })).toBeTruthy();
  });
});
