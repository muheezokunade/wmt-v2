import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import * as cards from '../../lib/shareCard';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/shareCard', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/shareCard')>();
  return { ...real, shareCard: vi.fn().mockResolvedValue('shared') };
});

describe('Year Wrapped (G-13)', () => {
  it('shows the year in a few numbers', async () => {
    const view = renderApp('/goals/wrapped/2027');
    view.queryClient.setQueryData(['wrapped', TEST_SPACE.id, TEST_USER.id, 2027], {
      year: 2027, days_on_track: 280, days_counted: 330, perfect_days: 64, best_streak: 41, xp: 12400,
      belts: ['yellow', 'green', 'blue'], goals_set: 30, goals_hit: 21,
    });
    expect(await screen.findByText('280')).toBeTruthy();
    expect(screen.getByText('41')).toBeTruthy();
    expect(screen.getByText('12,400')).toBeTruthy();
    expect(screen.getByText('Yellow, Green, Blue')).toBeTruthy();
    expect(screen.getByText(/of 30 goals hit/)).toBeTruthy();
  });

  it('shares the year as a card (G-11)', async () => {
    const user = userEvent.setup();
    const view = renderApp('/goals/wrapped/2027');
    view.queryClient.setQueryData(['wrapped', TEST_SPACE.id, TEST_USER.id, 2027], {
      year: 2027, days_on_track: 280, days_counted: 330, perfect_days: 64, best_streak: 41, xp: 12400,
      belts: [], goals_set: 30, goals_hit: 21,
    });
    await user.click(await screen.findByRole('button', { name: 'Share my year' }));
    expect(cards.shareCard).toHaveBeenCalledWith({
      label: '2027 WRAPPED', value: '280', unit: 'of 330 days', line: 'On track this year.', sub: 'Longest run 41 days · 64 perfect days',
    });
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
