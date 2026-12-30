/**
 * GOAL-SIM 3: what changed since the start of the month, for the month review. Plain functions, like the core: today is
 * passed in, and nothing here knows about any subject.
 *
 * Both numbers are for the same goal and the same last day: what's done in this goal, and what the rest of the time adds.
 * A goal carried into the next month is a new goal, so months aren't compared with each other yet.
 *
 * Excused days, leave and pauses never come in here, on purpose. When nothing here explains a change, for whatever reason,
 * everyone gets the same line (MOVES), and so does everyone whose number barely moved. Anything that needs to know why a
 * day didn't count doesn't belong in this file.
 */
import { outcome, shown, unitKind } from './general';
import { totalOf, type Projection } from './projection';

/** One goal's projection on one day, as goal_snapshots keeps it: no title, and nothing about days that didn't count. */
export type Snapshot = {
  goal: string;
  day: string;
  until: string;
  recorded: number;
  from: string;
  projected: number;
  activity: string;
  unit: string;
  basis: 'own' | 'plan';
  /** 0 to 1. */
  rate: number;
  perWeek: number;
  /** How much each time, or null when the goal's actions differ. */
  each: number | null;
  /** The actions it counted, by the id they keep when one is changed. */
  series: string[];
  engine: number;
};

/** What's kept of a projection. Null for the page tracker (it belongs to no goal) and for one with nothing to say. */
export function snapshotOf(p: Projection): Snapshot | null {
  if (!p.goal || p.rate === null || p.key !== `goal:${p.goal.id}` || p.date <= p.asOf || !(totalOf(p) > 0)) return null;
  const sizes = [...new Set(p.counts.map((c) => c.amount))];
  return {
    goal: p.goal.id, day: p.asOf, until: p.date, recorded: p.recorded.amount, from: p.recorded.from, projected: p.projected, activity: p.activity, unit: p.unit,
    basis: p.basis, rate: p.rate, perWeek: p.perWeek, each: sizes.length === 1 ? sizes[0]! : null, series: p.counts.map((c) => c.series).filter(Boolean).sort(), engine: p.v,
  };
}

export type Change = {
  now: string;
  then: string;
  /** One line, always there. */
  why: string;
};

/** The one line for a small, mixed or unclear change (Reviewer, 30 Dec). */
export const MOVES = 'This number moves as the year goes on.';
export const NEXT_MONTH = 'We’ll compare from next month.';

/** The last day a goal's total is for: the end of this year, or of the next one from 1 October. */
export function yearEnd(today: string): string {
  const year = Number(today.slice(0, 4));
  return `${Number(today.slice(5, 7)) >= 10 ? year + 1 : year}-12-31`;
}

/** "the end of the year", or "the end of 2028" when that isn't the year they're in. */
export const endWords = (until: string, today: string) => (until.slice(0, 4) === today.slice(0, 4) ? 'the end of the year' : `the end of ${until.slice(0, 4)}`);

const date = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));

/** "At the start of January", or "On 14 January" when they first looked later than the 7th. */
const whenWords = (day: string) => (Number(day.slice(8, 10)) <= 7 ? `At the start of ${date(day, { month: 'long' })}` : `On ${date(day, { day: 'numeric', month: 'long' })}`);

/** A number of a unit as it is: "5 pages", "₦500". */
const plain = (n: number, unit: string) => (unitKind(unit) === 'money' ? `₦${shown(n)}` : `${shown(n)} ${unit.trim()}`);

/** A total as a book count or hours when it reaches one. `books` is false for the Qur'an: its pages are never books. */
function big(n: number, unit: string, books: boolean): string | null {
  const kind = unitKind(unit);
  if (kind !== 'minutes' && !(kind === 'pages' && books)) return null;
  return outcome(n, unit)?.text.replace(/ of [\d,]+ pages$/, '') ?? null;
}

/** "9 books", "104 hours", "₦50,000", "120 walks": rounded down, never up. */
export const totalWords = (n: number, unit: string, books: boolean): string => big(n, unit, books) ?? plain(whole(n), unit);

/** A total is an estimate: past 10 it's a whole number, rounded down ("427 ayat", not "427.6"). */
const whole = (n: number) => (n >= 10 ? Math.floor(n + 1e-6) : n);

/** Two totals in the same words: books only when both reach one, so 1 book is never set beside 200 pages. */
function amounts(a: number, b: number, unit: string, books: boolean): [string, string] {
  const [x, y] = [big(a, unit, books), big(b, unit, books)];
  return x && y ? [x, y] : [plain(whole(a), unit), plain(whole(b), unit)];
}

const weeks = (from: string, to: string) => Math.max(0, (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 604_800_000);

/** A change under this share of the number it started from isn't worth a reason. */
const SMALL = 0.05;
/** One cause is named only when it explains this much of the change by itself, and not far more than there was: then another
 * cause pulled the other way. */
const MOST = 0.6;

const total = (s: Snapshot) => s.recorded + s.projected;

/** "8 days in 10", or "8 times in 10" for something that isn't every day. Rounded down. */
function tenths(s: Snapshot, daily: boolean): string {
  return `${Math.floor(s.rate * 10 + 1e-9)} ${daily ? 'days' : 'times'} in 10`;
}

function why(then: Snapshot, now: Snapshot, daily: boolean): string {
  const moved = total(now) - total(then);
  if (Math.abs(moved) < SMALL * total(then)) return MOVES;
  const gone = weeks(then.day, now.day);
  const left = weeks(now.day, now.until);
  // What each cause would have moved the total by, on its own.
  const plan = (now.perWeek - then.perWeek) * left * then.rate;
  const kept = (now.rate - then.rate) * (then.perWeek * gone + now.perWeek * left);
  const most = (part: number) => part / moved >= MOST && part / moved <= 1 / MOST;
  // Both at once is a mixed change: naming one would hide the other.
  if (most(plan) && !most(kept)) {
    if (then.series.join() !== now.series.join()) return 'You changed the goal.';
    if (then.each != null && now.each != null && then.each !== now.each) {
      return `You changed the amount from ${plain(then.each, now.unit)} to ${unitKind(now.unit) === 'money' ? plain(now.each, now.unit) : shown(now.each)}.`;
    }
    return 'You changed how much you do in a week.';
  }
  if (most(kept) && !most(plan) && now.basis === 'own') return now.rate >= 1 ? 'You’ve been keeping it every time.' : `You’ve been keeping it about ${tenths(now, daily)}.`;
  return MOVES;
}

/**
 * The month review's words for one goal, or null when there's nothing to compare: no snapshot of it, another unit or
 * activity, another last day or first day of what's logged, or sums that mean something else now. The screen then says
 * NEXT_MONTH. `daily`: every action it counts is a daily one.
 */
export function change(then: Snapshot | null | undefined, now: Snapshot | null | undefined, daily = true): Change | null {
  if (!then || !now || then.goal !== now.goal || then.day >= now.day || then.until !== now.until || then.from !== now.from) return null;
  if (then.engine !== now.engine || then.activity !== now.activity || then.unit.trim().toLowerCase() !== now.unit.trim().toLowerCase()) return null;
  if (!(total(then) > 0) || !(total(now) > 0)) return null;
  const [was, is] = amounts(total(then), total(now), now.unit, now.activity === 'general');
  const by = endWords(now.until, then.day);
  return {
    then: then.basis === 'own' ? `${whenWords(then.day)} you were heading for about ${was} by ${by}.` : `${whenWords(then.day)} your plan was for about ${was} by ${by}.`,
    now: was === is ? 'It’s still about that.' : `Now it’s about ${is}.`,
    why: why(then, now, daily),
  };
}
