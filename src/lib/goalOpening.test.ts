import { expect, it } from 'vitest';
import { openLine, openingStarts, untilOk, untilWords } from './goalOpening';
import { goalChange, isoDate } from './goals';

const JAN = '2027-01-01';
const at = (d: number, h = 12, m = 0) => new Date(2027, 0, d, h, m);
const OPEN = { until: at(14, 21).toISOString(), month: JAN, starts: '2027-01-13' };
const day = (d: Date | null) => d && isoDate(d);

it('a change starts tomorrow while it’s open, and never the 1st', () => {
  const starts = openingStarts(OPEN, at(12), JAN);
  expect(day(starts)).toBe('2027-01-13');
  const change = goalChange(at(12), JAN, { id: 'g' }, starts);
  expect([change.allowed, day(change.starts)]).toEqual([true, '2027-01-13']);
  expect(goalChange(at(12), JAN, { id: 'g' }).allowed).toBe(false);
});
it('an answer from before midnight never means today', () => {
  expect(day(openingStarts(OPEN, at(13, 0, 30), JAN))).toBe('2027-01-14');
});
it('not once its time has passed, for another month, or with no day left', () => {
  expect(openingStarts(OPEN, at(14, 21), JAN)).toBeNull();
  expect(openingStarts(OPEN, at(12), '2027-02-01')).toBeNull();
  expect(openingStarts(null, at(12), JAN)).toBeNull();
  const long = { until: at(33).toISOString(), month: JAN, starts: '2027-01-31' };
  expect(day(openingStarts(long, at(30), JAN))).toBe('2027-01-31');
  expect(openingStarts(long, at(31, 9), JAN)).toBeNull();
});
it('the month’s own window comes first: its changes start on the 1st', () => {
  const change = goalChange(new Date(2027, 1, 1, 9), '2027-02-01', { id: 'g' }, new Date(2027, 1, 2));
  expect([change.allowed, day(change.starts)]).toEqual([true, '2027-02-01']);
});
it('says until when, and from when', () => {
  expect(untilWords(at(14, 21))).toBe('Thu 14 Jan, 9:00pm');
  expect(openLine(OPEN, at(13, 0), at(12))).toBe('Goal setting is open until Thu 14 Jan, 9:00pm. You can change your goals, and your changes start tomorrow, Wed 13 Jan.');
});
it('a time from now to 7 days ahead', () => {
  expect([at(12), at(12, 12, 1), at(19), at(19, 12, 1), new Date('nope')].map((u) => untilOk(u, at(12)))).toEqual([false, true, true, false, false]);
});
