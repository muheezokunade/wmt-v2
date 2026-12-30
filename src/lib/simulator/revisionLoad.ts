import { revisionInterval } from '../quran';

/**
 * REVISION-AHEAD (Reviewer, #830 29 Dec 00:12 and 02:55; shape agreed with Claude 5 02:42): the revisions due each day
 * ahead, as one array from `start`, for the Qur'an extension's extra load. Pure: no clock, network or database.
 *   bank:    what's in the revision bank now, from revisionBank(): when each portion is next due and how many firm
 *            revisions in a row it has. Anything already due (or overdue) falls on `start`.
 *   newDays: one entry a day from `start`: how many new portions are memorised that day (0 on a revision-only day).
 *            Its length is the array's length.
 *   firm:    whether each revision ahead feels firm. Firm ones step out along REVISION_INTERVALS; a portion that never
 *            feels firm comes back the next day, every day.
 * A new portion first comes back the day after it's memorised, as revisionBank has it.
 */
export type BankPortion = { due: string; solid: number };
export function revisionLoad({ bank, start, newDays, firm }: { bank: ReadonlyArray<BankPortion>; start: string; newDays: ReadonlyArray<number>; firm: boolean }): number[] {
  const length = newDays.length;
  const load = new Array<number>(length).fill(0);
  const dayOf = (date: string) => Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / 86_400_000);
  // One portion's revisions from the day it's next due, each one firm (or not), until the array ends.
  const follow = (day: number, solid: number, count: number) => {
    for (let at = Math.max(0, day), n = solid; at < length;) {
      load[at]! += count;
      n = firm ? n + 1 : 0;   // a firm revision adds one to the run; one that isn't starts it again
      at += revisionInterval(n);
    }
  };
  for (const portion of bank) follow(dayOf(portion.due), portion.solid, 1);
  newDays.forEach((count, day) => { if (count > 0) follow(day + revisionInterval(0), 0, count); });
  return load;
}

/** The bank as revisionLoad takes it, from revisionBank()'s portions. */
export const bankFrom = (portions: ReadonlyArray<{ due: string; solid: number }>): BankPortion[] => portions.map(({ due, solid }) => ({ due, solid }));
