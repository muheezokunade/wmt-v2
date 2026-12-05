import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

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
});
