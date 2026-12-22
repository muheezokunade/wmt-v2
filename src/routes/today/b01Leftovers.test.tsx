import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { missItemsKey } from '../../lib/missed';
import { membershipKey } from '../../lib/membership';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// B-01 leftovers (Reviewer, #27, 22 Dec): when Today can't read the missed-day items or the membership, it says
// "We couldn't load …" with Try again, instead of showing nothing, so someone with a deadline is told.
vi.mock('../../lib/ticks', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/ticks')>();
  return { ...real, flushTicks: vi.fn().mockResolvedValue({ sent: 0, refused: [], offline: true }) };
});
vi.mock('../../lib/overdue', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/overdue')>();
  return { ...real, fetchOverdue: vi.fn().mockResolvedValue([]) };
});
beforeEach(() => window.localStorage.clear());
afterEach(() => vi.clearAllMocks());

const today: MyDay = {
  day: '2027-03-10', now: '2027-03-10T12:00:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [{ id: 't1', title: 'Pray Fajr on time', anchor: 'at_time', at_time: '05:20', must: true, goal_id: 'g1', pillar: 'faith', done: false }],
  result: null, yesterday: null, stats: { coins: 46, xp: 2860, streak: 12, best_streak: 20 }, week: { on_track: 3, closed: 3 },
  family: null, has_goals: true, plan_month: null,
};

function failed(view: ReturnType<typeof renderApp>, queryKey: readonly unknown[]) {
  view.queryClient.getQueryCache().build(view.queryClient, { queryKey: [...queryKey] })
    .setState({ status: 'error', error: new Error('offline'), fetchStatus: 'idle', data: undefined });
}

describe('B-01 leftovers on Today', () => {
  it('says it couldn’t load the missed days, with Try again', async () => {
    const view = renderApp('/today');
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), today);
    failed(view, missItemsKey(TEST_SPACE.id, TEST_USER.id));
    const alert = (await screen.findByText(/^We couldn't load your missed days\. Check your connection and try again\.$/)).closest('[role="alert"]') as HTMLElement;
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('says it couldn’t load the membership, with Try again', async () => {
    const view = renderApp('/today');
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), today);
    failed(view, [...membershipKey(TEST_SPACE.id, TEST_USER.id), 'now']);
    expect(await screen.findByText(/^We couldn't load your membership\. Check your connection and try again\.$/)).toBeTruthy();
  });

  it('says nothing when both loaded', async () => {
    const view = renderApp('/today');
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), today);
    view.queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), []);
    expect(await screen.findByText('Pray Fajr on time')).toBeTruthy();
    expect(screen.queryByText(/We couldn't load your missed days/)).toBeNull();
  });
});

describe('B-01 leftovers on You', () => {
  afterEach(() => { delete document.documentElement.dataset.look; });
  it('the new You: "Last 7 days" draws no count when the days didn’t load', async () => {
    document.documentElement.dataset.look = 'dawn';
    const view = renderApp('/you');
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), { ...today, week: { on_track: 0, closed: 0 } });
    failed(view, ['my-last-days', TEST_SPACE.id, TEST_USER.id, today.day]);
    expect(await screen.findByText(/^We couldn't load your last 7 days\./)).toBeTruthy();
    const card = screen.getByRole('region', { name: 'Last 7 days' });
    expect(card.textContent).not.toMatch(/on track|\d+ of \d+/);
  });
});
