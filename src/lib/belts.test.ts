import { describe, expect, it } from 'vitest';
import { beltFor, shownBelt } from './belts';

describe('belts (G-04)', () => {
  it('crosses each line at once, and never shows a lower belt than one reached', () => {
    expect(beltFor(999).belt.name).toBe('White');
    expect(beltFor(1000).belt.name).toBe('Yellow');
    expect(beltFor(4000).belt.name).toBe('Green');
    expect(shownBelt(3600, 'green').name).toBe('Green');
    expect(shownBelt(0, undefined).name).toBe('White');
    expect(shownBelt(1200, undefined).name).toBe('Yellow'); // until the reached belt loads
  });

  it('shows the reached belt, even when XP says more (Dec-45: held at the old belt until the first v2 XP)', () => {
    expect(shownBelt(6000, 'yellow').name).toBe('Yellow');
  });
});
