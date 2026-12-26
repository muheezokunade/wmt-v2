import { cleaned, distressed } from './coachText';

/**
 * COACH-PAST: how past goals went, in the only words anyone gets. The database (my_coach_past) answers with fixed words, and this
 * turns them into lines. The app shows them and the coach Worker makes them again itself, so what is sent is what was seen.
 */
export const PAST_VERSION = '2026-12-28';
export const MOST_LINES = 8;

const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WENT: Record<string, string> = { well: 'went well', mostly: 'went well most of the time', half: 'went well about half the time', hard: 'was hard' };
const GOING: Record<string, string> = { well: 'is going well', mostly: 'is going well most of the time', half: 'is going well about half the time', hard: 'has been hard' };

function line(raw: unknown): string | null {
  const row = (raw ?? {}) as Record<string, unknown>;
  if (row.what === 'part') return row.better === 'morning' ? 'Mornings go better than evenings.' : row.better === 'evening' ? 'Evenings go better than mornings.' : null;
  if (row.what === 'weekday') return typeof row.day === 'number' && DAYS[row.day] ? `${DAYS[row.day]} are harder than other days.` : null;
  const went = typeof row.word === 'string' ? (row.month === null ? GOING : WENT)[row.word] : undefined;
  if (row.what !== 'goal' || !went || typeof row.title !== 'string') return null;
  const title = row.title.normalize('NFC').replace(/\s+/g, ' ').replace(/"/g, '\'').trim();
  // A title with anything private in it, or a sign of distress, gives no line at all: half a title would say something was there.
  if (!title || cleaned(title).text !== title || distressed(title)) return null;
  const when = row.month === null ? 'this month' : typeof row.month === 'string' && MONTHS.includes(row.month) ? `in ${row.month}` : null;
  return when && `"${title}" ${went} ${when}.`;
}

/** The lines, goals first. Anything we don't know gives no line. */
export function pastLines(rows: unknown): string[] {
  const lines = Array.isArray(rows) ? rows.map(line).filter((l): l is string => l !== null) : [];
  return [...new Set(lines)].slice(0, MOST_LINES);
}
