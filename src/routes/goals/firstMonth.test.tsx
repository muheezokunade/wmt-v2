import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as goals from '../../lib/goals';
import * as review from '../../lib/monthReview';
import { firstDayKey } from '../../lib/weeklyStory';
import { drawShareCard } from '../../lib/drawShareCard';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/drawShareCard', () => ({ drawShareCard: vi.fn(() => Promise.resolve(new Blob(['png'], { type: 'image/png' }))) }));
Object.assign(URL, { createObjectURL: () => 'blob:card', revokeObjectURL: () => undefined });

/**
 * FIRST-MONTH (Reviewer, #830 24 Dec): someone whose first counted day is after the 25th has a few days of that month, and its
 * targets are for all of it. For that first month only, no review, no card for it on Today and no "month gone" bar on Goals.
 */
const JAN = '2027-01-01';
const GOAL: goals.Goal = {
  id: 'goal-1', month: JAN, pillar: 'health', title: 'Walk every day', why: '', target_value: 30, target_unit: 'walks',
  position: 0, dropped_from: null,
  actions: [{ id: 't1', title: 'Walk for 20 minutes', schedule: 'daily', days: null, anchor: 'after_asr', at_time: null, must: false }],
};
const RECAP: review.MonthRecap = {
  month: JAN, ready: true, days_on_track: 5, days_counted: 5, perfect_days: 5,
  goals: [{ id: 'goal-1', title: 'Walk every day', pillar: 'health', target: 30, unit: 'walks', progress: 5, pct: 17, hit: false }],
  review: null,
};
const LATE = ['2027-01-26', '2027-01-27', '2027-01-28', '2027-01-31'];
const USUAL = '2026-11-10';

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

function goalsOn(now: Date, firstDay: string | null) {
  vi.setSystemTime(now);
  const view = renderApp('/goals');
  view.queryClient.setQueryData(goals.goalsKey(TEST_SPACE.id, TEST_USER.id, JAN), [GOAL]);
  view.queryClient.setQueryData(goals.goalProgressKey(TEST_SPACE.id, TEST_USER.id, JAN), new Map([['goal-1', 3]]));
  view.queryClient.setQueryData(firstDayKey(TEST_SPACE.id, TEST_USER.id), firstDay);
  return view;
}

describe('FIRST-MONTH: the rule', () => {
  it('a first counted day on the 26th, 27th, 28th or 31st: that month is a late first month, and only that one', () => {
    for (const first of LATE) {
      expect(review.lateFirstMonth(JAN, first, first)).toBe(true);
      expect(review.lateFirstMonth('2027-02-01', first, '2027-02-10')).toBe(false);
    }
    expect(review.lateFirstMonth(JAN, '2027-01-25', '2027-01-30')).toBe(false);
  });

  it('a normal month: someone here before it, or who started early in it', () => {
    expect(review.lateFirstMonth(JAN, USUAL, '2027-01-31')).toBe(false);
    expect(review.lateFirstMonth(JAN, '2027-01-03', '2027-01-31')).toBe(false);
    expect(review.lateFirstMonth('2026-12-01', '2026-12-27', '2026-12-29')).toBe(true);
  });

  it('nothing of theirs has closed yet: their first counted day is today or later', () => {
    expect(review.lateFirstMonth('2026-12-01', null, '2026-12-26')).toBe(true);
    expect(review.lateFirstMonth(JAN, null, '2027-01-10')).toBe(false);
  });
});

describe('FIRST-MONTH: Goals', () => {
  for (const first of LATE) {
    it(`first counted day ${first}: no "month gone" bar and no review on the 31st`, async () => {
      goalsOn(new Date(2027, 0, 31, 13, 0), first);
      expect((await screen.findByText(/of the way to this month.s targets/)).textContent).not.toContain('month gone');
      expect(screen.queryByRole('link', { name: 'Review January' })).toBeNull();
    });
  }

  it('the 28th, before the review opens: no line saying when it does', async () => {
    goalsOn(new Date(2027, 0, 28, 10, 0), '2027-01-27');
    expect((await screen.findByText(/of the way to this month.s targets/)).textContent).not.toContain('month gone');
    expect(screen.queryByText(/Your January review opens/)).toBeNull();
  });

  it('a normal month: the bar, and the review on the 31st', async () => {
    goalsOn(new Date(2027, 0, 31, 13, 0), USUAL);
    expect((await screen.findByText(/of the way to this month.s targets/)).textContent).toContain('100% of the month gone');
    expect(screen.getByRole('link', { name: 'Review January' })).toBeTruthy();
  });

  it('a normal month, mid-month: the line saying when the review opens', async () => {
    goalsOn(new Date(2027, 0, 15, 10, 0), USUAL);
    expect(await screen.findByText('Your January review opens Fri 29 Jan.')).toBeTruthy();
  });
});

describe('FIRST-MONTH: the review page', () => {
  it('a late first month: no goal called Missed, and no "0 of 1 goals hit"', async () => {
    vi.setSystemTime(new Date(2027, 1, 1, 9, 0));
    const view = renderApp('/goals/review/2027-01-01');
    view.queryClient.setQueryData(firstDayKey(TEST_SPACE.id, TEST_USER.id), '2027-01-27');
    view.queryClient.setQueryData(review.monthRecapKey(TEST_SPACE.id, TEST_USER.id, JAN), RECAP);
    expect(await screen.findByText('of 5 days on track')).toBeTruthy();
    expect(screen.queryByText('Missed')).toBeNull();
    expect(screen.queryByText(/goals? hit/)).toBeNull();
    expect(screen.getByText('5 of 30 walks')).toBeTruthy();
  });

  it('a normal month: Missed, as before', async () => {
    vi.setSystemTime(new Date(2027, 1, 1, 9, 0));
    const view = renderApp('/goals/review/2027-01-01');
    view.queryClient.setQueryData(firstDayKey(TEST_SPACE.id, TEST_USER.id), USUAL);
    view.queryClient.setQueryData(review.monthRecapKey(TEST_SPACE.id, TEST_USER.id, JAN), RECAP);
    expect(await screen.findByText('Missed')).toBeTruthy();
  });

  // The card for WhatsApp says what the page says (Reviewer, 24 Dec 19:57): no "0 of 3 goals hit".
  for (const [first, said] of [['2027-01-27', null], [USUAL, '0 of 1']] as const) {
    it(`Share my month, first counted day ${first}: ${said ? `"${said}" goals hit` : 'no goals line'}`, async () => {
      vi.setSystemTime(new Date(2027, 1, 1, 9, 0));
      const user = userEvent.setup();
      const view = renderApp('/goals/review/2027-01-01');
      view.queryClient.setQueryData(firstDayKey(TEST_SPACE.id, TEST_USER.id), first);
      view.queryClient.setQueryData(review.monthRecapKey(TEST_SPACE.id, TEST_USER.id, JAN), RECAP);
      await user.click(await screen.findByRole('button', { name: 'Share my month' }));
      await waitFor(() => expect(drawShareCard).toHaveBeenCalled());
      const stats = vi.mocked(drawShareCard).mock.calls[0]![0].stats;
      expect(stats).toContainEqual({ value: '5', label: 'perfect days' });
      if (said) expect(stats).toContainEqual({ value: said, label: 'goals hit' });
      else expect(stats?.some((x) => x.label === 'goals hit')).toBe(false);
    });
  }
});
