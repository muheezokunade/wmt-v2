// FAMILY-PCT (#27, Muheez 20 Dec): the family always sees each member's %, consent or not, so no circle
// says "private" any more. A member with no % for today (no actions yet) reads "no ticks yet".
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StoryCircle } from './StoryCircle';
import { storyStatus } from './storyStatus';

describe('FAMILY-PCT: no "private" in the family', () => {
  it('FAMILY-PCT-11: no % today is "no ticks yet", never "private"', () => {
    const status = storyStatus({ pct: null, target: 80 });
    expect(status).toBe('none');
    render(<StoryCircle name="Chinedu" face="CH" status={status} />);
    expect(screen.getByRole('img', { name: 'Chinedu, no ticks yet' })).toBeTruthy();
    expect(screen.queryByText('private')).toBeNull();
  });

  it('FAMILY-PCT-12: a % shows the normal status, quiet still wins', () => {
    expect(storyStatus({ pct: 50, target: 80 })).toBe('behind');
    expect(storyStatus({ pct: 90, target: 80 })).toBe('onTrack');
    expect(storyStatus({ pct: null, target: 80, quietDays: 3, quietAfter: 2 })).toBe('quiet');
  });
});
