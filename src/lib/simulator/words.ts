/**
 * GOAL-SIM: the simulator's sentences. The realistic number comes first and largest, then the number if every one is kept,
 * never the 100% number alone (Reviewer #830 c790, rule 2). "How often you keep it", never a score.
 */
import { addMonths, type SimSchedule } from './core';
import { shown, unitKind } from './general';
import type { GoalProjection } from './goal';

/** 0.8 as "8 days in 10". GOAL-SIM 2: their own pace moves in twentieths, so 0.85 is "17 days in 20". */
export function keepWords(keep: number): string {
  const twentieths = Math.round(Math.min(1, Math.max(0, keep)) * 20);
  if (twentieths === 20) return 'every day';
  return twentieths % 2 === 0 ? `${twentieths / 2} days in 10` : `${twentieths} days in 20`;
}

/** The same for an action that isn't daily: "8 times in 10". */
export const keptWords = (keep: number, daily: boolean) => (daily ? keepWords(keep) : keepWords(keep).replace('days', 'times').replace('every day', 'every time'));

/** "18 May", with the year when it's more than 11 months after `from`. Every date a screen shows has "about" before it. */
export function aboutDate(day: string, from: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  const far = day > addMonths(from, 11);
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', ...(far ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(d);
}

/** "31 December 2027". */
export const wholeDate = (day: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));

/** "₦292,000", "876 pages", "1 session": a number with its unit, the way it's said. */
export function amountWords(n: number, unit: string): string {
  const number = shown(n);
  if (unitKind(unit) === 'money') return `₦${number}`;
  const u = unit.trim() || 'times';
  if (number !== '1') return `${number} ${u}`;
  return `1 ${u.replace(/(ss|x|ch|sh)es$/i, '$1').replace(/([^s])s$/i, '$1')}`;
}

/** An estimate said as one: whole numbers from 10 up, always down. */
export const aboutWords = (n: number, unit: string) => amountWords(n >= 10 ? Math.floor(n + 1e-9) : n, unit);

/** "every day", "on weekdays", "3 times a week", "on Mon, Wed and Fri". */
export function scheduleWords(s: SimSchedule): string {
  if (s.kind === 'daily') return 'every day';
  if (s.kind === 'weekdays') return 'on weekdays';
  if (s.kind === 'perWeek') return s.times === 1 ? 'once a week' : `${s.times} times a week`;
  const names = [...s.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]);
  return names.length === 7 ? 'every day' : `on ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? 'no days'}`;
}

/**
 *  The goal editor's one line, for a year kept at 80%: "About 876 pages in a year if you keep 8 days in 10. 1,095 if you
 * keep it every day." Null when there's nothing true to say (no action with an amount, no days, only prayers: #830 01:02,
 * point 4).
 */
/** "every day" for a daily action, "every time" for any other (Reviewer #830 06:10). */
export const everyWords = (daily: boolean) => (daily ? 'every day' : 'every time');

export function editorLine(p: GoalProjection | null, keep = 0.8, daily = true): string | null {
  if (!p || p.counted === 0 || !(p.totalIfAll > 0)) return null;
  const unit = p.unit.trim() || 'done';
  const all = p.totalIfAll;
  if (keep >= 1 || Math.abs(p.total - all) < 1e-9) return `About ${shown(all)} ${unit} in a year if you keep ${everyWords(daily)}.`;
  return `About ${shown(p.total)} ${unit} in a year if you keep ${keepWords(keep)}. ${shown(all)} if you keep ${everyWords(daily)}.`;
}

/** GOAL-SIM (Reviewer 13:44): until pauses are counted, the screens say so, in these words. */
export const PAUSES_NOTE = 'Pauses and excused days aren’t counted here.';
/** GOAL-SIM 2: the same for everyone, whatever is or isn't booked. */
export const BOOKED_NOTE = 'An estimate, not a promise. Pauses and days off you’ve booked are left out.';
