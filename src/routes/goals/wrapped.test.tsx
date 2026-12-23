import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { drawShareCard } from '../../lib/drawShareCard';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/drawShareCard', () => ({ drawShareCard: vi.fn(() => Promise.resolve(new Blob(['png'], { type: 'image/png' }))) }));
Object.assign(URL, { createObjectURL: () => 'blob:card', revokeObjectURL: () => undefined });

describe('Year Wrapped (G-13)', () => {
  const next = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Next' }));
  const kicker = () => screen.getByRole('heading', { level: 1 }).textContent;

  it('M-11: shows the year one number at a time and ends on the belt, with Share there', async () => {
    const user = userEvent.setup();
    const view = renderApp('/goals/wrapped/2027');
    view.queryClient.setQueryData(['wrapped', TEST_SPACE.id, TEST_USER.id, 2027], {
      year: 2027, days_on_track: 280, days_counted: 330, perfect_days: 64, best_streak: 41, xp: 12400,
      belts: ['yellow', 'green', 'blue'], goals_set: 30, goals_hit: 21,
    });
    expect(await screen.findByText('280')).toBeTruthy();
    expect(screen.getByText('of 330 days on track')).toBeTruthy();
    expect(screen.queryByText('41')).toBeNull();
    for (const value of ['41', '64', '21', '12,400', 'Blue']) {
      expect(screen.queryByRole('button', { name: 'Share my year' })).toBeNull();
      await next(user);
      expect(screen.getByText(value)).toBeTruthy();
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
    }
    expect(kicker()).toBe('6 of 6 · Your belts');
    expect(screen.getByText('This year: Yellow, Green, Blue.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Share my year' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Slide 2: Your longest run' }));
    expect(screen.getByText('41')).toBeTruthy();
  });

  it('M-36: counts one of anything as one, and a year with no days yet has nothing to share', async () => {
    const user = userEvent.setup();
    const view = renderApp('/goals/wrapped/2027');
    const key = ['wrapped', TEST_SPACE.id, TEST_USER.id, 2027];
    const year = { year: 2027, days_on_track: 1, days_counted: 2, perfect_days: 1, best_streak: 1, xp: 0, belts: [], goals_set: 1, goals_hit: 0 };
    view.queryClient.setQueryData(key, year);
    expect(await screen.findByText('of 2 days on track')).toBeTruthy();
    for (const line of ['day on track in a row', 'perfect day', 'of 1 goal hit']) {
      await next(user);
      expect(screen.getByText(line)).toBeTruthy();
    }
    expect(kicker(), 'no slide for no XP, or for no belt').toBe('4 of 4 · Your goals');
    view.queryClient.setQueryData(key, { ...year, days_on_track: 0, days_counted: 0 });
    expect(await screen.findByText('Your 2027 Wrapped fills in as you go.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Share my year' })).toBeNull();
  });

  it('shares the year as a card (CARD-02)', async () => {
    const user = userEvent.setup();
    const view = renderApp('/goals/wrapped/2027');
    view.queryClient.setQueryData(['wrapped', TEST_SPACE.id, TEST_USER.id, 2027], {
      year: 2027, days_on_track: 280, days_counted: 330, perfect_days: 64, best_streak: 41, xp: 12400,
      belts: ['green', 'blue'], goals_set: 30, goals_hit: 21,
    });
    await user.click(await screen.findByRole('button', { name: 'Slide 6: Your belts' }));
    await user.click(screen.getByRole('button', { name: 'Share my year' }));
    await waitFor(() => expect(drawShareCard).toHaveBeenCalledWith(expect.objectContaining({
      label: 'MY 2027 WRAPPED', value: '280', unit: '/330', line: 'days on track.',
      stats: [{ value: '41', label: 'longest run' }, { value: '64', label: 'perfect days' }, { value: 'Blue', label: 'belt' }],
    }), expect.anything()));
  });

  it('UI-03b: Goals, Year opens the Wrapped from a row with a chevron in Dawn and Dusk, so it reads as something to tap', async () => {
    document.documentElement.dataset.look = 'dawn';
    try {
      renderApp('/goals/year');
      const year = new Date().getFullYear();
      const link = await screen.findByRole('link', { name: new RegExp(`Your ${year} Wrapped`) });
      expect(link.getAttribute('href')).toBe(`/goals/wrapped/${year}`);
      expect(link.textContent).toContain('Your year in WMT');
      expect(link.querySelector('svg'), 'a chevron').not.toBeNull();
    } finally {
      delete document.documentElement.dataset.look;
    }
  });
});
