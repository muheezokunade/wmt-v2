/**
 * COME-BACK (Reviewer, #830 28 Dec 23:38; Muheez approved the drawing): the day after a miss, one card on Today shows
 * what they've kept and how to get the streak back. Three good days in a row bring it back (private.streak_run). These are
 * the card's words, kept apart from the screen so the rules can be tested. Only the member sees any of this.
 */
import { addDays } from './excused';
import type { ComeBackInfo } from './today';

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
const ORDINAL = ['No', 'One', 'Two'];

export type ComeBackDot = { n: 1 | 2 | 3; kind: 'kept' | 'today' | 'ahead'; label: string };
export type ComeBackWords = {
  title: string;
  text: string;
  /** The row of three: only the days that count, never a skipped one named. Null when there's no offer. */
  dots: ComeBackDot[] | null;
  /** What a good day is, under the row. */
  rule: string | null;
};

const weekday = (iso: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));

/** The three dots: the kept days by their own weekday, then Today, then the days ahead as if each counts (a forecast). */
export function comeBackDots(keptDays: string[], today: string): ComeBackDot[] {
  return ([1, 2, 3] as const).map((n) => {
    const kept = keptDays[n - 1];
    if (kept) return { n, kind: 'kept', label: weekday(kept) };
    if (n === keptDays.length + 1) return { n, kind: 'today', label: 'Today' };
    return { n, kind: 'ahead', label: weekday(addDays(today, n - keptDays.length - 1)) };
  });
}

/** The card's words, or null when Today has nothing to say about a miss. `standard` is the Space's % (80). */
export function comeBackWords(info: ComeBackInfo | null | undefined, today: string, standard = 80): ComeBackWords | null {
  if (!info) return null;
  const rule = `A good day: your five prayers and ${standard}% of your actions.`;
  switch (info.state) {
    case 'waiting': {
      const dots = comeBackDots(info.kept_days, today);
      if (info.kept === 0) {
        return info.yesterday
          ? { title: 'Yesterday was missed. Today is yours.', text: `You kept ${info.waiting} of your last ${info.waiting + 1} days. Keep the next 3 and your ${info.waiting}-day streak comes back.`, dots, rule }
          : { title: `Your ${info.waiting}-day streak is waiting.`, text: 'Keep the next 3 days and it comes back.', dots, rule };
      }
      return { title: `${ORDINAL[info.kept]} good ${info.kept === 1 ? 'day' : 'days'} done. ${info.kept === 1 ? 'Two' : 'One'} to go.`, text: `Your ${info.waiting}-day streak is waiting.`, dots, rule: null };
    }
    case 'back':
      return { title: `Your streak is back: ${plural(info.streak, 'day')}`, text: 'You missed a day, then kept the next three. Alhamdulillah.', dots: null, rule: null };
    case 'ended':
      return {
        title: 'A new streak starts today',
        text: info.best && info.best > info.ended
          ? `The ${info.ended}-day one has ended. Your longest is still ${plural(info.best, 'day')}.`
          : `The ${info.ended}-day one has ended. It's still your longest.`,
        dots: null, rule: null,
      };
    case 'missed':
      return { title: 'Yesterday was missed. Today is yours.', text: 'A new streak starts with one good day.', dots: null, rule: null };
  }
}

/** The kind line "Message" opens, for them to change before they send it themselves. */
export const comeBackMessage = (buddy: string) => `Assalamu alaykum ${buddy}, I missed yesterday. Keep me going these next three days, in shaa Allaah?`;

/** After their first tick of a visit's start: the small Day 1 card's one line. */
export function comeBackSmall(info: ComeBackInfo): string | null {
  if (info.state !== 'waiting') return null;
  return `Day ${info.kept + 1} of 3 · your ${info.waiting}-day streak is waiting`;
}
