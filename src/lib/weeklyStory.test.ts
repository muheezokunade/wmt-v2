import { describe, expect, it } from 'vitest';
import { hadFullWeek } from './weeklyStory';

describe('QA-1e: a full week as a member', () => {
  const week = { week_start: '2027-03-01' };
  it.each([
    [null, false], [undefined, false], ['2027-03-02', false], ['2027-03-01', true], ['2026-11-12', true],
  ])('first closed day %s → %s', (first, shown) => expect(hadFullWeek(week, first)).toBe(shown));
});
