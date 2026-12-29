/**
 * GOAL-SIM 1b: the Qur'an extension, reading first (quran-assessment.md, sections 6, 8 and 9). It loads only with a Qur'an
 * simulation, and the core never imports it. Reading, memorising, revising, listening and understanding are never added
 * together. No reward is counted or mentioned. Pages follow the 604-page Mushaf the reader uses (quranIndex.ts).
 */
import { finishDate, type SimSchedule, type SimSpan } from './core';

export const MUSHAF_PAGES = 604;

/** The five activities, kept apart: a total of one is never added to another's. */
export type QuranActivity = 'reading' | 'memorising' | 'revising' | 'listening' | 'understanding';

export function canAdd(a: QuranActivity, b: QuranActivity): boolean {
  return a === b;
}

/**
 * The day a reading is expected to finish, from the page they're on (their khatm place: pages already read in this
 * reading, 0 to 604) at a pace and a rate of keeping it. The start day if it's already finished; null if it can't be
 * (nothing a day, nothing kept) within ten years.
 */
export function khatmDate(
  place: number,
  plan: { perDay: number; schedule?: SimSchedule; start: string; pauses?: readonly SimSpan[] },
  keep: number,
): string | null {
  const done = Math.min(MUSHAF_PAGES, Math.max(0, place));
  return finishDate({ amount: plan.perDay, schedule: plan.schedule ?? { kind: 'daily' }, start: plan.start, pauses: plan.pauses, done }, keep, MUSHAF_PAGES);
}

/**
 * Whole readings finished over a period, starting from a place: readings begin again at page 1. 300 pages from page 500
 * finish one reading (at 604) and leave 196 of the next.
 */
export function readingsFinished(place: number, pages: number): number {
  const from = Math.min(MUSHAF_PAGES, Math.max(0, place));
  return Math.floor((from + Math.max(0, pages)) / MUSHAF_PAGES + 1e-9) - Math.floor(from / MUSHAF_PAGES + 1e-9);
}

/** Pages as readings, rounded down to a half, never up: "about 1 and a half readings". */
export function readingsWords(pages: number): string {
  const halves = Math.floor((Math.max(0, pages) / MUSHAF_PAGES) * 2 + 1e-9);
  if (halves === 0) return 'less than half a reading';
  const whole = Math.floor(halves / 2);
  const half = halves % 2 === 1;
  if (whole === 0) return 'about half a reading';
  return `about ${whole}${half ? ' and a half' : ''} ${whole === 1 && !half ? 'reading' : 'readings'}`;
}

/**
 * New memorisation stops at the end of the Mushaf, less what's already memorised (Reviewer #830 c790, rule 4). Always
 * "pages of new memorisation, before revision", never "you'll have memorised".
 */
export function memorisationCap(projected: number, alreadyMemorised: number): number {
  return Math.max(0, Math.min(projected, MUSHAF_PAGES - Math.max(0, alreadyMemorised)));
}
