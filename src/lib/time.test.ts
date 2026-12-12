import { describe, expect, it } from 'vitest';
import { formatRecentIn } from './time';

describe('formatRecentIn (Reviewer, 12 Dec: family thread times)', () => {
  // Saturday 12 Dec 2026, 8:02pm in Lagos.
  const now = new Date('2026-12-12T19:02:00Z');
  it('gives the weekday within the last 6 days and the date before that, on the member’s clock', () => {
    expect(formatRecentIn(new Date('2026-12-12T19:02:00Z'), 'Africa/Lagos', now)).toBe('Sat 8:02pm');
    expect(formatRecentIn(new Date('2026-12-10T06:00:00Z'), 'Africa/Lagos', now)).toBe('Thu 7:00am');
    expect(formatRecentIn(new Date('2026-12-07T06:00:00Z'), 'Africa/Lagos', now)).toBe('Mon 7:00am');
    expect(formatRecentIn(new Date('2026-12-03T19:14:00Z'), 'Africa/Lagos', now)).toBe('Thu 3 Dec, 8:14pm');
  });
  it('uses the member’s zone, not the browser’s', () => {
    // 11:30pm Friday in London is already Saturday in Lagos.
    expect(formatRecentIn(new Date('2026-12-11T23:30:00Z'), 'Africa/Lagos', now)).toBe('Sat 12:30am');
    expect(formatRecentIn(new Date('2026-12-11T23:30:00Z'), 'Europe/London', now)).toBe('Fri 11:30pm');
  });
});
