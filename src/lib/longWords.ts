/**
 * NO-LIMITS (Muheez, 30 Dec): what a person writes has no small limit. The database keeps one high safety ceiling for all of
 * it (20270222997640). Past it the app says so and leaves every word in the box: nothing is cut.
 */
export const MOST_WORDS = 20_000;

/** How many characters over the ceiling this is; 0 when it fits. Counted as the database counts, so one emoji is one. */
export function overLong(...texts: Array<string | null | undefined>): number {
  return Math.max(0, ...texts.map((text) => (!text || text.length <= MOST_WORDS ? 0 : [...text.trim()].length - MOST_WORDS)));
}

const count = (n: number) => n.toLocaleString('en-GB');
export const overLongLine = (over: number) =>
  `This holds up to ${count(MOST_WORDS)} characters. Yours is ${count(over)} over, and all of it is still here.`;

/** For the database's own "too long" answers. */
export const TOO_LONG = `That’s over ${count(MOST_WORDS)} characters, the most one box holds. Your words are still here.`;
