import { formatDateTimeIn, formatTimeIn } from '../../time';
import type { Box, RefusedItem, WaitingItem } from './box';

/** OFFLINE-3: the words for what's waiting, what wasn't saved and why. One place, so they can be checked together. */

const dateIn = (at: number, timeZone?: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
const DAY_MS = 86_400_000;

/** "9:40am", "yesterday, 9:40pm" or "Sat 19 Dec, 9:40pm", on the member's own clock. */
export function whenText(at: number, now: number, timeZone?: string): string {
  const then = dateIn(at, timeZone);
  if (then === dateIn(now, timeZone)) return formatTimeIn(new Date(at), timeZone);
  if (then === dateIn(now - DAY_MS, timeZone)) return `yesterday, ${formatTimeIn(new Date(at), timeZone)}`;
  return formatDateTimeIn(new Date(at), timeZone);
}

/** "Tue 22 Dec": a plain date, so no time zone moves it. */
export const dayText = (day: string): string =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));

/** The day on the screen is over on her own clock, and the next one hasn't come. */
export const dayIsOver = (day: string, now: number, timeZone?: string): boolean => dateIn(now, timeZone) > day;

export const itemName = (item: WaitingItem): string => (item.kind === 'entry' ? 'Your journal entry' : (item.title ?? 'An action'));

const WHY: Record<string, string> = {
  day_locked: 'That day had already locked.',
  day_not_started: 'That day hadn’t started yet.',
  task_not_on_day: 'That action isn’t on that day any more.',
  ticking_blocked: 'Ticking is paused until something overdue is done.',
  space_paused: 'Your group is paused, and days don’t count while it is.',
  not_allowed: 'You’re not in that group any more.',
  day_out_of_range: 'That day is more than 14 days ago.',
  replaced: 'You closed that day again later, and that one was kept.',
  too_old: 'It waited more than 14 days to be sent.',
  wrong_file: 'Its voice note couldn’t be found.',
};
/** Why the server wouldn't take it. An answer we have no words for still says that it wasn't saved. */
export const whyText = (item: RefusedItem): string => WHY[item.reason] ?? 'WMT couldn’t accept it.';

export type LineNow = {
  offline: boolean;
  box: Box;
  /** When the server last sent the day on the screen; null when there's no day on it. */
  updatedAt: number | null;
  /** Connected, but the day on the screen is an old one still being refreshed. */
  behind: boolean;
  /** The day on the screen, "2026-12-22". */
  day: string | null;
  now: number;
  timeZone?: string;
};
export type Line = { text: string; details: boolean };

/** The one line, or null when there's nothing to say. The most important thing comes first, and only two are said at once. */
export function lineFor({ offline, box, updatedAt, behind, day, now, timeZone }: LineNow): Line | null {
  const { waiting, refused, unclaimed } = box;
  const loose = waiting.filter((i) => !i.onPhone).length;
  const updated = updatedAt === null ? null : `Last updated ${whenText(updatedAt, now, timeZone)}.`;
  const say: string[] = [];
  if (refused.length) say.push(`${refused.length} ${refused.length === 1 ? 'wasn’t' : 'weren’t'} saved.`);
  // TICK-STORAGE: never "saved on this phone" when it isn't.
  if (loose) say.push(`${loose} ${loose === 1 ? 'isn’t' : 'aren’t'} saved on this phone. Keep WMT open until ${loose === 1 ? 'it’s' : 'they’re'} sent.`);
  // Before what waits: she must always know that it's yesterday on the screen.
  const old = offline && day !== null && dayIsOver(day, now, timeZone);
  if (old) say.push(`This is ${dayText(day)}. Today’s actions come when you’re back online.`);
  if (!loose && waiting.length) say.push(`${refused.length ? '' : 'Saved on this phone. '}${waiting.length} waiting to send.`);
  if (unclaimed.length) say.push(`${unclaimed.length === 1 ? 'A journal entry' : 'Journal entries'} on this phone: ${unclaimed.length === 1 ? 'is it' : 'are they'} yours?`);
  if (offline && !old) say.push(waiting.length || refused.length ? (updated ?? 'You’re offline.') : ['You’re offline.', updated].filter(Boolean).join(' '));
  else if (behind && updated) say.push(`${updated} Connecting…`);
  if (!say.length) return null;
  return { text: say.slice(0, 2).join(' '), details: waiting.length + refused.length + unclaimed.length > 0 };
}

/** What she has begun and not sent, in the sign-out warning. */
export const unfinishedName = (kind: 'draft' | 'reading'): string => (kind === 'draft' ? 'Your journal entry, not finished' : 'Your Qur’an reading, not saved');
export const unfinishedTitle = (count: number): string => (count === 1 ? '1 thing isn’t finished' : `${count} things aren’t finished`);
export const unfinishedText = (count: number): string =>
  (count === 1 ? 'It’s only on this phone. To keep it, finish it first. If you sign out now, it’s lost.' : 'They’re only on this phone. To keep them, finish them first. If you sign out now, they’re lost.');
/** Some of it is waiting to go and some isn't finished. */
export const bothText = (offline: boolean): string =>
  `They’re only on this phone. ${offline ? 'Connect to the internet and WMT sends what’s ready.' : 'We couldn’t send everything just now.'} What isn’t finished, you finish yourself. If you sign out now, they’re lost.`;

/** The sign-out warning: "3 things haven’t been sent". */
export function unsentTitle(count: number): string {
  return count === 1 ? '1 thing hasn’t been sent' : `${count} things haven’t been sent`;
}
export function unsentText(count: number, offline: boolean): string {
  const [they, them] = count === 1 ? ['It’s', 'it'] : ['They’re', 'them'];
  return `${they} only on this phone. ${offline ? `Connect to the internet and WMT sends ${them} first.` : `We couldn’t send ${them} just now.`} If you sign out now, ${count === 1 ? 'it’s' : 'they’re'} lost.`;
}
