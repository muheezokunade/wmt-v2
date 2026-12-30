import { describe, expect, it } from 'vitest';
import { MOST_WORDS, overLong, overLongLine } from './longWords';

describe('NO-LIMITS: the one high ceiling', () => {
  it('counts as the database does: one emoji or Arabic letter is one, and spaces around it are none', () => {
    expect(overLong('ب'.repeat(MOST_WORDS))).toBe(0);
    expect(overLong('🌙'.repeat(MOST_WORDS))).toBe(0);
    expect(overLong('🌙'.repeat(MOST_WORDS + 2))).toBe(2);
    expect(overLong(`${'a'.repeat(MOST_WORDS)}   `)).toBe(0);
    expect(overLong(null, undefined, '')).toBe(0);
    expect(overLong('short', 'a'.repeat(MOST_WORDS + 5))).toBe(5);
  });
  it('says how far over it is, and that nothing is lost', () => {
    expect(overLongLine(1234)).toBe('This holds up to 20,000 characters. Yours is 1,234 over, and all of it is still here.');
  });
});
