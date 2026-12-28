/**
 * GOAL-SIM: the plain extension, for goals of any pillar. It knows units, which may be added together, and how a total
 * becomes something people recognise. Every conversion says what it assumes. Money is only added up: no growth, no
 * interest, no advice. Nothing here is about the Qur'an (that extension loads on its own).
 */

/** What a unit measures. Only totals of the same kind are ever added together. */
export type UnitKind = 'pages' | 'minutes' | 'hours' | 'money' | 'sessions' | 'count';

const KINDS: ReadonlyArray<[UnitKind, RegExp]> = [
  ['pages', /^pages?$/],
  ['minutes', /^(minutes?|mins?)$/],
  ['hours', /^(hours?|hrs?)$/],
  ['money', /^(₦|naira|n|ngn)$/],
  ['sessions', /^(sessions?|times?|workouts?|lessons?|classes?)$/],
];

/** The kind of a goal's free-text unit ("pages", "mins", "₦"). Anything else is a plain count of that unit. */
export function unitKind(unit: string): UnitKind {
  const u = unit.trim().toLowerCase();
  return KINDS.find(([, re]) => re.test(u))?.[0] ?? 'count';
}

/** Whether two units' totals may be added together: the same kind, and for a plain count the same word. */
export function addable(a: string, b: string): boolean {
  const ka = unitKind(a);
  return ka === unitKind(b) && (ka !== 'count' || a.trim().toLowerCase() === b.trim().toLowerCase());
}

/** A total in something people recognise, with the assumption it rests on. Null when there's nothing honest to add. */
export type Outcome = { text: string; assumes: string | null };

/** The usual length of a book, which the member can change. */
export const BOOK_PAGES = 250;

const whole = (n: number) => Math.floor(n + 1e-9);
const commas = (n: number) => whole(n).toLocaleString('en-GB');

/**
 * Pages as books ("4 books and 95 pages, at 250 pages a book"), minutes as hours ("104 hours"), money as itself. Rounded
 * down, never up: "about" a number is never more than the sum gives.
 */
export function outcome(total: number, unit: string, opts: { bookPages?: number } = {}): Outcome | null {
  if (!(total > 0)) return null;
  switch (unitKind(unit)) {
    case 'pages': {
      const size = Math.max(1, Math.round(opts.bookPages ?? BOOK_PAGES));
      const books = whole(total / size);
      if (books < 1) return null;
      const rest = whole(total - books * size);
      return {
        text: `${commas(books)} ${books === 1 ? 'book' : 'books'}${rest ? ` and ${commas(rest)} ${rest === 1 ? 'page' : 'pages'}` : ''}`,
        assumes: `at ${commas(size)} pages a book`,
      };
    }
    case 'minutes': {
      const hours = whole(total / 60);
      return hours >= 1 ? { text: `${commas(hours)} ${hours === 1 ? 'hour' : 'hours'}`, assumes: null } : null;
    }
    default:
      return null;
  }
}

/** A number as it's shown: whole numbers with commas, a half kept as ".5", anything finer to one decimal, always down. */
export function shown(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  const tenths = Math.floor(n * 10 + 1e-9) / 10;
  return Number.isInteger(tenths) ? commas(tenths) : `${commas(tenths)}.${Math.round((tenths % 1) * 10)}`;
}
