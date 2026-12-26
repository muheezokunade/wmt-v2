import { describe, expect, it } from 'vitest';
import { deadlineWords } from './deadlineWords';

describe('FEE-DEADLINE: a deadline with its hour', () => {
  it('names the hour and the day, in the member’s zone', () => {
    expect(deadlineWords('2027-01-06T22:00:00Z', 'Africa/Lagos')).toBe('11pm on Wednesday 6 January');
    expect(deadlineWords('2027-01-06T22:00:00Z', 'UTC')).toBe('10pm on Wednesday 6 January');
  });
  it('keeps minutes when there are any, and midnight is 12am', () => {
    expect(deadlineWords('2027-01-06T21:30:00Z', 'Africa/Lagos')).toBe('10:30pm on Wednesday 6 January');
    expect(deadlineWords('2027-01-06T23:00:00Z', 'Africa/Lagos')).toBe('12am on Thursday 7 January');
  });
});
