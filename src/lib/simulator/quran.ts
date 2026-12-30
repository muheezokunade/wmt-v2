/**
 * GOAL-SIM 1b: the Qur'an extension, reading first (quran-assessment.md, sections 6, 8 and 9). It loads only with a Qur'an
 * simulation, and the core never imports it. Reading, memorising, revising, listening and understanding are never added
 * together. No reward is counted or mentioned. Pages follow the 604-page Mushaf the reader uses (quranIndex.ts).
 */
import { addMonths, finishDate, type SimSchedule, type SimSpan } from './core';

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

/**
 * A pace is either their own, from what they've logged (the last 30 days ÷ 30, so the days they missed are already in it),
 * or a plan they type. Their own pace never goes through "how often you read" (Reviewer #830 07:16): it would count the
 * missed days twice.
 */
export type ReadingPace = { kind: 'own'; perDay: number } | { kind: 'plan'; perDay: number; keep: number };

/** The rate to keep a pace at: 1 for their own, the chosen rate for a plan. */
export const keepFor = (pace: ReadingPace) => (pace.kind === 'own' ? 1 : pace.keep);

/** When this reading finishes at a pace, from their place. */
export function readingFinish(place: number, pace: ReadingPace, start: string): string | null {
  return khatmDate(place, { perDay: pace.perDay, start }, keepFor(pace));
}

/**
 * A period's pages as they are: "about 1,168 pages. That's 1 full reading and 564 pages of the next." Under 604 pages,
 * only the pages (#830 07:16). Whole pages, rounded down.
 */
export function readingsSplit(pages: number): { pages: number; full: number; next: number } {
  const whole = Math.floor(Math.max(0, pages) + 1e-9);
  return { pages: whole, full: Math.floor(whole / MUSHAF_PAGES), next: whole % MUSHAF_PAGES };
}

/**
 * GOAL-SIM (Claude 4's read, 3): a period's pages counted from where they are now, not from page 0. From page 500, a year
 * of 1,168 pages "finishes this reading and 1 more, and 460 pages of the next".
 */
export function readingsFrom(place: number, pages: number): { pages: number; reach: number; finishes: boolean; more: number; next: number } {
  const from = Math.min(MUSHAF_PAGES, Math.max(0, Math.floor(place)));
  const whole = Math.floor(Math.max(0, pages) + 1e-9);
  const end = from + whole;
  if (end < MUSHAF_PAGES) return { pages: whole, reach: end, finishes: false, more: 0, next: 0 };
  const after = end - MUSHAF_PAGES;
  return { pages: whole, reach: MUSHAF_PAGES, finishes: true, more: Math.floor(after / MUSHAF_PAGES), next: after % MUSHAF_PAGES };
}

/** The words for readingsFrom, singular and plural right. */
export function readingsFromWords(r: ReturnType<typeof readingsFrom>): string {
  const pages = (n: number) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'page' : 'pages'}`;
  if (!r.finishes) return `That takes you to page ${r.reach.toLocaleString('en-GB')} of ${MUSHAF_PAGES}.`;
  return `That finishes this reading${r.more ? ` and ${r.more.toLocaleString('en-GB')} more` : ''}${r.next ? `, and ${pages(r.next)} of the next` : ''}.`;
}

/** "18 May", with the year when it's more than 11 months after `from`. */
export function aboutDate(day: string, from: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  const far = day > addMonths(from, 11);
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', ...(far ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(d);
}
