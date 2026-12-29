// GOAL-SIM 1b: the place and pace from the member's own record (Reviewer #830 07:31).
import { describe, expect, it } from 'vitest';
import { paceOf, placeOf } from './quranSimRecord';

const days = (from: string, n: number, pages: (i: number) => number) =>
  Array.from({ length: n }, (_, i) => ({ day: new Date(Date.parse(`${from}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10), pages: pages(i) }));

describe('GOAL-SIM 1b: their own record', () => {
  it('the place is pages read in this reading: the next page to read, less one', () => {
    expect(placeOf({ page: 121 })).toBe(120);
    expect(placeOf({ page: 1 })).toBe(0);
    expect(placeOf({ page: 700 })).toBe(604);
  });

  it('the pace is the last 30 days ÷ 30, counting a first record older than the window', () => {
    // Read 4 pages every other day for the last 30 days, first record two months ago.
    const recent = days('2027-01-01', 30, (i) => (i % 2 ? 0 : 4)).filter((d) => d.pages > 0);
    expect(paceOf(recent, '2026-11-01', '2027-01-30')).toBe(60 / 30);
  });

  it('÷ the days since the first record when fewer than 30, and nothing before 14 days', () => {
    expect(paceOf(days('2027-01-01', 20, () => 3), '2027-01-01', '2027-01-20')).toBe(3);
    expect(paceOf(days('2027-01-01', 10, () => 3), '2027-01-01', '2027-01-10')).toBeNull();
    expect(paceOf([], null, '2027-01-10')).toBeNull();
  });

  it('a pace of 0 is never shown: no pace, so they type a number', () => {
    expect(paceOf([], '2026-10-01', '2027-01-30')).toBeNull();
  });
});
