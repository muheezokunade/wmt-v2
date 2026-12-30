/**
 * REVISION-AHEAD: one table of cases for revisionLoad's test and for the simulator's (Claude 5, #830 29 Dec 02:42), so the
 * two can't drift apart. From quran-assessment.md §7: one new portion every day from day 0, every revision firm, with
 * REVISION_INTERVALS. `due` is the revisions due on day `day` (portions learned on days 0 to day − 1).
 */
export const REVISION_CASES: ReadonlyArray<{ day: number; due: number; label: string }> = [
  { day: 30, due: 4, label: '30 days' },
  { day: 90, due: 6, label: '90 days' },
  { day: 180, due: 9, label: '180 days' },
  { day: 365, due: 15, label: '1 year' },
  { day: 730, due: 27, label: '2 years' },
  { day: 1208, due: 43, label: '1,208 days, the whole Mushaf' },
];
