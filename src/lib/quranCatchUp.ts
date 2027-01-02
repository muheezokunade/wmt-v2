/**
 * PAGES-READ: turning a page in the Mushaf only keeps the member's place; pages count when they say "Done reading". Somebody
 * who read on without saying it had a place ahead of their khatm, and nothing they read after that could be counted.
 * A place a little ahead (up to 20 pages, a juz) is taken as read on, and offered. Farther than that is somebody who went to
 * look at another surah: nothing is offered, and their khatm stays where it is.
 */
export const CATCH_UP_PAGES = 20;

/** How many pages come before this place that the khatm hasn't counted: 14 for a khatm at page 3 and a place at page 17. */
export function uncounted(khatmPage: number, placePage: number | null | undefined): number {
  const pages = (placePage ?? 0) - khatmPage;
  return pages > 0 && pages <= CATCH_UP_PAGES ? pages : 0;
}

/** "Pages 3 to 17", or "Page 3". */
export const pagesWords = (from: number, to: number) => (from === to ? `Page ${from}` : `Pages ${from} to ${to}`);
