import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as review from '../../lib/monthReview';
import { mustRuleKey } from '../../lib/today';
import { drawShareCard } from '../../lib/drawShareCard';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/drawShareCard', () => ({ drawShareCard: vi.fn(() => Promise.resolve(new Blob(['png'], { type: 'image/png' }))) }));
Object.assign(URL, { createObjectURL: () => 'blob:card', revokeObjectURL: () => undefined });
vi.mock('../../lib/monthReview', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/monthReview')>();
  return { ...real, saveMonthReview: vi.fn() };
});
afterEach(() => vi.clearAllMocks());

const RECAP: review.MonthRecap = {
  month: '2027-03-01', ready: true, days_on_track: 22, days_counted: 28, perfect_days: 4,
  goals: [
    { id: 'g1', title: 'Read', pillar: 'learning', target: 10, unit: 'sessions', progress: 8, pct: 80, hit: true },
    { id: 'g2', title: 'Walk', pillar: 'health', target: 20, unit: 'walks', progress: 5, pct: 25, hit: false },
  ],
  review: null,
};

describe('Month review (G-13)', () => {
  it('opens in the last 3 days of a month and the first 3 of the next', () => {
    expect(review.reviewMonthFor('2027-03-28')).toBeNull();
    expect(review.reviewMonthFor('2027-03-29')).toBe('2027-03-01');
    expect(review.reviewMonthFor('2027-02-26')).toBe('2027-02-01');
    expect(review.reviewMonthFor('2027-04-03')).toBe('2027-03-01');
    expect(review.reviewMonthFor('2027-04-04')).toBeNull();
  });

  it('reads a short or any-day link as the month, and anything else as no month (Reviewer, 12 Dec)', () => {
    expect(review.monthFromParam('2026-11')).toBe('2026-11-01');
    expect(review.monthFromParam('2026-11-01')).toBe('2026-11-01');
    expect(review.monthFromParam('2026-11-17')).toBe('2026-11-01');
    expect(['2026-13', '2026-02-30', 'november', '', '2026-1']).toEqual(['2026-13', '2026-02-30', 'november', '', '2026-1'].filter((x) => review.monthFromParam(x) === null));
  });

  it('opens the short link /goals/review/2027-03 at the full month address', async () => {
    const view = renderApp('/goals/review/2027-03');
    view.queryClient.setQueryData(review.monthRecapKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'), RECAP);
    expect(await screen.findByText('22')).toBeTruthy();
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/goals/review/2027-03-01'));
  });

  it('leaves MUST out where a missed MUST does not fail the day, and "yet" once the month can be reviewed', async () => {
    const view = renderApp('/goals/review/2027-03-01');
    const key = review.monthRecapKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01');
    view.queryClient.setQueryData(mustRuleKey(TEST_SPACE.id), false);
    view.queryClient.setQueryData(key, RECAP);
    expect(await screen.findByText(/you did enough of your actions that day\. Perfect/)).toBeTruthy();
    view.queryClient.setQueryData(key, { ...RECAP, days_counted: 0 });
    expect(await screen.findByText('No days counted in March.')).toBeTruthy();
    view.queryClient.setQueryData(key, { ...RECAP, days_counted: 0, ready: false });
    expect(await screen.findByText('No days counted in March yet.')).toBeTruthy();
  });

  it('says a link that is not a month is wrong, instead of blaming the connection', async () => {
    renderApp('/goals/review/2027-13');
    expect(await screen.findByText(/That link doesn.t point to a month/)).toBeTruthy();
    expect(screen.queryByText(/Check your connection/)).toBeNull();
  });

  it('shows days on track, each goal hit or missed at 80%, and saves the three answers', async () => {
    const user = userEvent.setup();
    vi.mocked(review.saveMonthReview).mockResolvedValue(true);
    const view = renderApp('/goals/review/2027-03-01');
    view.queryClient.setQueryData(review.monthRecapKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'), RECAP);
    expect(await screen.findByText('22')).toBeTruthy();
    expect(screen.getByText('of 28 days on track')).toBeTruthy();
    expect(screen.getByText(/^4 perfect days · 1 of 2 goals hit/).textContent).toContain('On track: you did enough of your actions that day, and every MUST. Perfect');
    const invalidate = vi.spyOn(view.queryClient, 'invalidateQueries');
    expect(screen.getByText('Hit')).toBeTruthy();
    expect(screen.getByText('Missed')).toBeTruthy();
    // WHATS-THIS (Dec-35): the questions have their short explainer.
    expect(screen.getByRole('button', { name: "About The month's questions" })).toBeTruthy();
    // N-31: each ring takes its result's colour, not its pillar's.
    expect(screen.getAllByRole('img').filter((r) => r.hasAttribute('data-tone')).map((r) => r.getAttribute('data-tone')).sort()).toEqual(['hit', 'missed']);
    expect(screen.getByText('8 of 10 sessions')).toBeTruthy();
    await user.type(screen.getByLabelText('What worked this month?'), 'Mornings');
    expect(screen.queryByLabelText('Where did you fall short, and why?'), 'one question at a time').toBeNull();
    expect(screen.queryByRole('button', { name: 'Save review' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Where did you fall short, and why?'));
    await user.type(screen.getByLabelText('Where did you fall short, and why?'), 'Evenings');
    await user.click(screen.getByRole('button', { name: 'Previous' }));
    expect(screen.getByLabelText<HTMLTextAreaElement>('What worked this month?').value).toBe('Mornings');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.type(screen.getByLabelText("One thing you'll change next month"), 'Phone away at 10');
    await user.click(screen.getByRole('button', { name: 'Save review' }));
    await waitFor(() => expect(review.saveMonthReview).toHaveBeenCalledWith(TEST_SPACE.id, '2027-03-01', { worked: 'Mornings', fellShort: 'Evenings', change: 'Phone away at 10' }));
    expect(await screen.findByText('Saved. +50 XP for your month review.')).toBeTruthy();
    // G-04: the XP and the belt it may have earned are read again for Today.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['my-day', TEST_SPACE.id] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['my-belt', TEST_SPACE.id] });
  });

  it('says "+50 XP" for the first save only: it is given once', async () => {
    const user = userEvent.setup();
    vi.mocked(review.saveMonthReview).mockResolvedValue(true);
    const view = renderApp('/goals/review/2027-03-01');
    const key = review.monthRecapKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01');
    view.queryClient.setQueryData(key, RECAP);
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Save review' }));
    expect(await screen.findByText('Saved. +50 XP for your month review.')).toBeTruthy();
    await user.click(await screen.findByRole('button', { name: 'Save review' }));
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(review.saveMonthReview).toHaveBeenCalledTimes(2);
  });

  it('says only "Saved." for a review saved on another day', async () => {
    const user = userEvent.setup();
    vi.mocked(review.saveMonthReview).mockResolvedValue(true);
    const view = renderApp('/goals/review/2027-03-01');
    view.queryClient.setQueryData(review.monthRecapKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'),
      { ...RECAP, review: { worked: 'Mornings', fell_short: null, change: null, saved_at: '2027-03-29T19:00:00Z' } });
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Save review' }));
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });

  it('M-36: a month with nothing in it says so and offers no card; one of anything is singular', async () => {
    const view = renderApp('/goals/review/2027-03-01');
    const key = review.monthRecapKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01');
    view.queryClient.setQueryData(key, { ...RECAP, days_on_track: 0, days_counted: 0, perfect_days: 0, goals: [] });
    expect(await screen.findByText('You had no goals in March.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Share my month' })).toBeNull();
    expect(screen.queryByText(/0 of 0/)).toBeNull();
    expect(screen.queryByText(/counts as hit/)).toBeNull();
    view.queryClient.setQueryData(key, { ...RECAP, days_on_track: 1, days_counted: 1, perfect_days: 1, goals: RECAP.goals.slice(0, 1) });
    expect(await screen.findByText('of 1 day on track')).toBeTruthy();
    // TEN-DAYS: someone with a day or two in the month isn't told what they hit or missed.
    expect(screen.getByText(/^1 perfect day/).textContent).not.toMatch(/goal/);
    expect(screen.getByText('Too few days counted in March to score these goals.')).toBeTruthy();
    expect(screen.queryByText('Missed')).toBeNull();
    view.queryClient.setQueryData(key, { ...RECAP, days_on_track: 4, days_counted: 4, perfect_days: 1, goals: RECAP.goals.slice(0, 1) });
    expect(await screen.findByText(/^1 perfect day · 1 of 1 goal hit/)).toBeTruthy();
  });

  it('shares the month as a card (CARD-02)', async () => {
    const user = userEvent.setup();
    const view = renderApp('/goals/review/2027-03-01');
    view.queryClient.setQueryData(review.monthRecapKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'), RECAP);
    await user.click(await screen.findByRole('button', { name: 'Share my month' }));
    expect(await screen.findByRole('dialog', { name: 'Share your card' })).toBeTruthy();
    await waitFor(() => expect(drawShareCard).toHaveBeenCalledWith(expect.objectContaining({
      label: 'MARCH', value: '22', unit: '/28', line: 'days on track.',
      stats: [{ value: '4', label: 'perfect days' }, { value: '1 of 2', label: 'goals hit' }],
    }), expect.anything()));
    expect(await screen.findByRole('img', { name: /^Your card: MARCH\. 22\/28/ })).toBeTruthy();
  });
});
