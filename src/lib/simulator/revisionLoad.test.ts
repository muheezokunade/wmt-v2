import { describe, expect, it } from 'vitest';
import { revisionBank, REVISION_INTERVALS, type HifdhLog } from '../quran';
import { bankFrom, revisionLoad } from './revisionLoad';
import { REVISION_CASES } from './revisionCases';

const everyDay = (n: number) => new Array<number>(n).fill(1);

describe('REVISION-AHEAD: the revisions due each day ahead', () => {
  it('one list of intervals, the one revisionBank uses', () => {
    expect(REVISION_INTERVALS).toEqual([1, 3, 7, 14, 30]);
  });

  it.each(REVISION_CASES)('one new portion a day, all firm: $due due on day $day ($label), as quran-assessment.md §7 has it', ({ day, due }) => {
    const load = revisionLoad({ bank: [], start: '2027-01-12', newDays: everyDay(day + 1), firm: true });
    expect(load[day]).toBe(due);
  });

  it('a new portion comes back the next day, then after 3, 7, 14 and every 30 days', () => {
    const load = revisionLoad({ bank: [], start: '2027-01-12', newDays: [1, ...new Array<number>(90).fill(0)], firm: true });
    expect(load.flatMap((n, day) => (n ? [day] : []))).toEqual([1, 4, 11, 25, 55, 85]);
  });

  it('a portion that never feels firm comes back every day', () => {
    const load = revisionLoad({ bank: [], start: '2027-01-12', newDays: [1, 0, 0, 0, 0, 0], firm: false });
    expect(load).toEqual([0, 1, 1, 1, 1, 1]);
  });

  it('revision-only days add no new portions, and revisions still fall on them', () => {
    const week = [1, 1, 1, 0, 1, 1, 0]; // the 4th and 7th days kept for revision
    const load = revisionLoad({ bank: [], start: '2027-01-12', newDays: [...week, ...week], firm: true });
    expect(load[3]).toBeGreaterThan(0);
    expect(load.reduce((a, b) => a + b, 0)).toBeLessThan(revisionLoad({ bank: [], start: '2027-01-12', newDays: everyDay(14), firm: true }).reduce((a, b) => a + b, 0));
  });

  it('starts from the real bank: what is due or overdue falls on the first day, and a weak portion comes back sooner', () => {
    const log = (over: Partial<HifdhLog>): HifdhLog => ({ id: 'a', day: '2027-01-01', portion: 'Al-Mulk 1-30', units: 30, unit: 'ayat', firmness: 4, revises: null, ...over });
    const logs = [
      log({}), log({ id: 'r1', day: '2027-01-02', revises: 'a' }), log({ id: 'r2', day: '2027-01-05', revises: 'a' }), // two firm: back after 7
      log({ id: 'b', day: '2027-01-09', portion: 'An-Naba' }), log({ id: 'r3', day: '2027-01-10', revises: 'b', firmness: 2 }), // weak: back next day
      log({ id: 'c', day: '2026-12-01', portion: 'Al-Qalam' }), // never revised: overdue
    ];
    const bank = revisionBank(logs, '2027-01-12');
    const portions = [...bank.recent, ...bank.older];
    expect(portions.map((p) => [p.portion, p.due, p.solid])).toEqual(expect.arrayContaining([
      ['Al-Mulk 1-30', '2027-01-12', 2], ['An-Naba', '2027-01-11', 0], ['Al-Qalam', '2026-12-02', 0],
    ]));
    const load = revisionLoad({ bank: bankFrom(portions), start: '2027-01-12', newDays: new Array<number>(20).fill(0), firm: true });
    expect(load[0]).toBe(3); // all three are due today or before
    // Revised firm today: An-Naba and Al-Qalam (none firm in a row yet) come back in 3 days; Al-Mulk (two) in 14.
    expect(load.flatMap((n, day) => (n ? [[day, n]] : []))).toEqual([[0, 3], [3, 2], [10, 2], [14, 1]]);
  });

  it('nothing ahead: an empty array', () => {
    expect(revisionLoad({ bank: [{ due: '2027-01-12', solid: 0 }], start: '2027-01-12', newDays: [], firm: true })).toEqual([]);
  });
});
