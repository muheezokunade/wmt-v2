import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as weekly from '../../lib/weeklyReview';
import * as review from '../../lib/monthReview';
import { goalsKey, goalProgressKey, type Goal } from '../../lib/goals';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/weeklyReview', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/weeklyReview')>();
  return { ...real, saveWeeklyReview: vi.fn() };
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 2, 14, 12, 0)); // Sunday 14 March 2027
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const KEY = weekly.weeklyReviewKey(TEST_SPACE.id, TEST_USER.id);
const OPEN: weekly.WeeklyReview = {
  enabled: true, open: true, week: '2027-03-08', opens_on: '2027-03-14', closes_at: '2027-03-15T22:00:00Z',
  goals: [
    { id: 'g1', title: "Read Qur'an", pillar: 'faith', planned: 6, done: 5, pct: 83, aim: null, next_aim: null },
    { id: 'g2', title: 'Walk', pillar: 'health', planned: 3, done: 2, pct: 67, aim: 3, next_aim: null },
  ],
  review: null,
};
const GOAL: Goal = {
  id: 'g1', month: '2027-03-01', pillar: 'faith', title: "Read Qur'an", why: null, target_value: 30, target_unit: 'days', position: 0, dropped_from: null,
  actions: [{ id: 'a1', title: 'Read a page', schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false }],
};
function goalsTab(data: weekly.WeeklyReview) {
  const view = renderApp('/goals');
  view.queryClient.setQueryData(goalsKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'), [GOAL]);
  view.queryClient.setQueryData(goalProgressKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'), new Map([['g1', 12]]));
  view.queryClient.setQueryData(KEY, data);
  return view;
}

describe('weekly review helpers (G-WR)', () => {
  it('names the week, Monday to Sunday, across months too', () => {
    expect(weekly.weekLabel('2027-03-08')).toBe('Mon 8 – Sun 14 March');
    expect(weekly.weekLabel('2027-03-29')).toBe('Mon 29 March – Sun 4 April');
  });
  it('says each goal\'s week and how last week\'s aim went', () => {
    expect(weekly.weekLine({ planned: 6, done: 5, pct: 83 })).toBe('5 of 6 days · 83%');
    expect(weekly.weekLine({ planned: 0, done: 0, pct: null })).toBe('Nothing planned this week');
    expect(weekly.aimLine({ aim: 3, done: 2 })).toBe('Aim was 3 days: 2 done');
    expect(weekly.aimLine({ aim: 3, done: 4 })).toBe('Aim was 3 days: done');
    expect(weekly.aimLine({ aim: null, done: 4 })).toBeNull();
  });
});

describe('Weekly review on Goals (G-WR)', () => {
  it('N-09: comes in together with the goals, not after them', async () => {
    let answer!: (review: weekly.WeeklyReview) => void;
    const view = renderApp('/goals');
    void view.queryClient.fetchQuery({ queryKey: KEY, queryFn: () => new Promise<weekly.WeeklyReview>((resolve) => { answer = resolve; }) });
    view.queryClient.setQueryData(goalsKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'), [GOAL]);
    view.queryClient.setQueryData(goalProgressKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'), new Map([['g1', 12]]));
    await waitFor(() => expect(view.container.querySelector('[aria-busy="true"]')).toBeTruthy());
    expect(screen.queryByText("Read Qur'an")).toBeNull();
    act(() => answer(OPEN));
    expect(await screen.findByText("Read Qur'an")).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Start my review' })).toBeTruthy();
  });

  it('N-09: a review that doesn’t answer holds the goals up for a second, no longer', async () => {
    const view = renderApp('/goals');
    void view.queryClient.fetchQuery({ queryKey: KEY, queryFn: () => new Promise<weekly.WeeklyReview>(() => {}) });
    view.queryClient.setQueryData(goalsKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'), [GOAL]);
    view.queryClient.setQueryData(goalProgressKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'), new Map([['g1', 12]]));
    expect(await screen.findByText("Read Qur'an")).toBeTruthy();
  });

  it('N-09: a review that can’t be read leaves the goals on the screen', async () => {
    const view = renderApp('/goals');
    void view.queryClient.fetchQuery({ queryKey: KEY, queryFn: () => Promise.reject(new Error('no')) }).catch(() => undefined);
    view.queryClient.setQueryData(goalsKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'), [GOAL]);
    view.queryClient.setQueryData(goalProgressKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'), new Map([['g1', 12]]));
    const goal = await screen.findByText("Read Qur'an");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(goal.isConnected).toBe(true);
  });

  it('shows nothing while the Space has it switched off, and says when the month review opens (N-38)', async () => {
    goalsTab({ enabled: false });
    expect(await screen.findByText('Your March review opens Mon 29 Mar.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Review March' })).toBeNull();
    expect(screen.queryByText('Weekly review · Sunday')).toBeNull();
  });
  it('on Sunday, offers the review; the month review waits for the month\'s last 3 days', async () => {
    goalsTab(OPEN);
    expect((await screen.findByRole('link', { name: 'Start my review' })).getAttribute('href')).toBe('/goals/week');
    expect(screen.getByText('Weekly review · Sunday')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Review March' })).toBeNull();
  });
  it('once saved, says it\'s done and lets her see it', async () => {
    goalsTab({ ...OPEN, review: { aims: [], reflection: 'x', saved_at: '2027-03-14T12:00:00Z' } });
    expect(await screen.findByRole('link', { name: 'See my review' })).toBeTruthy();
    expect(screen.getByText(/Done for this week/)).toBeTruthy();
  });
  it('mid-week, shows the week so far and when it opens', async () => {
    vi.setSystemTime(new Date(2027, 2, 10, 12, 0));
    goalsTab({ ...OPEN, open: false });
    expect(await screen.findByText('This week so far: 7 of 9 days on your goals. Your review opens on Sunday.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Start my review' })).toBeNull();
  });
  it('in the month\'s last 3 days, shows the month review too', async () => {
    vi.setSystemTime(new Date(2027, 2, 29, 12, 0));
    goalsTab({ ...OPEN, open: false });
    expect(await screen.findByRole('link', { name: 'Review March' })).toBeTruthy();
  });
});

describe('Weekly review page (G-WR)', () => {
  it('shows each goal\'s week, keeps or sets aims, and saves with one reflection: +25 XP', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    vi.mocked(weekly.saveWeeklyReview).mockResolvedValue(25);
    const view = renderApp('/goals/week');
    view.queryClient.setQueryData(KEY, OPEN);
    expect(await screen.findByText('Mon 8 – Sun 14 March')).toBeTruthy();
    expect(screen.getByText(/^Only you can see this\./)).toBeTruthy();
    expect(screen.getByText('5 of 6 days · 83%')).toBeTruthy();
    expect(screen.getByText('Aim was 3 days: 2 done')).toBeTruthy();
    // WHATS-THIS (Dec-35): the aims and the question each have their short explainer.
    expect(screen.getByRole('button', { name: 'About Keep it or set an aim' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'About What will you do differently next week?' })).toBeTruthy();
    const walk = screen.getByRole('radiogroup', { name: 'Next week, Walk' });
    await user.click(within(walk).getByRole('radio', { name: 'Set an aim' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Days to aim for next week, Walk' }), '4');
    await user.type(screen.getByLabelText('What will you do differently next week?'), 'Walk after Asr');
    await user.click(screen.getByRole('button', { name: 'Save my review' }));
    await waitFor(() => expect(weekly.saveWeeklyReview).toHaveBeenCalledWith(TEST_SPACE.id, '2027-03-08', [{ goal_id: 'g2', days: 4 }], 'Walk after Asr'));
    expect(await screen.findByText('Saved. +25 XP for your weekly review.')).toBeTruthy();
  });
  it('says so when it has closed', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    vi.mocked(weekly.saveWeeklyReview).mockRejectedValue({ message: 'not_open' });
    const view = renderApp('/goals/week');
    view.queryClient.setQueryData(KEY, OPEN);
    await user.click(await screen.findByRole('button', { name: 'Save my review' }));
    expect(await screen.findByText(/This week’s review has closed/)).toBeTruthy();
  });
  it('before Sunday, shows the week so far with no form', async () => {
    const view = renderApp('/goals/week');
    view.queryClient.setQueryData(KEY, { ...OPEN, open: false });
    expect(await screen.findByText(/Your weekly review opens on Sunday/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save my review' })).toBeNull();
  });
  it('M-31: when it\'s off, says it isn\'t open yet and goes back to Goals', async () => {
    const view = renderApp('/goals/week');
    view.queryClient.setQueryData(KEY, { enabled: false });
    expect(await screen.findByText(/^The weekly review isn.t open yet\.$/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Goals' }).getAttribute('href')).toBe('/goals');
  });
});

describe('Month review with weekly reviews (G-WR, Muheez 3 B)', () => {
  it('shows "n of m weekly reviews done" and what she wrote', async () => {
    const view = renderApp('/goals/review/2027-03-01');
    view.queryClient.setQueryData(review.monthRecapKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'), {
      month: '2027-03-01', ready: true, days_on_track: 20, days_counted: 28, perfect_days: 2, goals: [], review: null,
      weekly: { done: 3, of: 4, answers: [{ week: '2027-03-08', reflection: 'Walk after Asr' }] },
    } satisfies review.MonthRecap);
    expect(await screen.findByText('3 of 4 weekly reviews done')).toBeTruthy();
    expect(screen.getByText('Walk after Asr')).toBeTruthy();
  });
});
