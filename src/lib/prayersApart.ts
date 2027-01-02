import { dayKey } from './dayKey';

/**
 * PRAYERS-APART (Muheez, via the Reviewer, #830 27 Dec): from 1 January 2027 the five prayers stand on their own. All five
 * that are due must be ticked, and the 80% comes from a member's own actions only. The words on the website, Terms,
 * Welcome and Our rules change from that day; before it, they read exactly as they did.
 *
 * The date is here in the code (Reviewer, 17:32: a repository variable could be forgotten). It is the same date as the
 * database's space_settings.prayers_apart_from.
 */
export const PRAYERS_APART_FROM = '2027-01-01';

/**
 * SOLAH-WORDS (Muheez, via the Reviewer, 2 January 2027): a prayer left unticked no longer makes the day missed. It is the
 * database's space_settings.prayers_compulsory for WMT: the signed-in screens read that (usePrayersCompulsory), and the
 * public pages, which can't, go by this. If the setting is switched back on, change this with it, and the old words return.
 */
export const PRAYERS_COMPULSORY: boolean = false;
/** The day Terms last changed: when the words of SOLAH-WORDS went out. */
export const SOLAH_WORDS_FROM = '2027-01-02';

/** The calendar day in WMT's own time zone (Lagos): the public pages go by it. */
export function wmtDay(now: Date = new Date()): string {
  return dayKey(now, 'Africa/Lagos');   // DAY-KEY (#1028): never how a locale writes a date
}

/** Whether the new rule's words apply on this day (YYYY-MM-DD). */
export function prayersApartOn(day: string, from: string | null = PRAYERS_APART_FROM): boolean {
  return Boolean(from && day >= from);
}

/** For the public pages: from the start date, in Lagos. */
export const prayersApartNow = (now: Date = new Date(), from: string | null = PRAYERS_APART_FROM): boolean => prayersApartOn(wmtDay(now), from);

/**
 * Reviewer, #830 28 Dec 05:40 (SIGN-UP-OVER-THE-RELEASE 2b): "Read the full rulebook" from Welcome goes by the same day as
 * the rules version recorded (private.covenant_version: the member's own date + 1), so someone reading at 11:50pm on
 * 31 December reads the words they'll be held to. Welcome passes that day as ?day=YYYY-MM-DD; Terms and Our rules keep it
 * on their links to each other. Without it (anyone else), the public pages go by Lagos as before.
 */
export function rulesDay(search: string): string | null {
  const day = new URLSearchParams(search).get('day');
  return day && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T12:00:00Z`)) ? day : null;
}

/** The public rules' words: by the day Welcome passed, or by Lagos today. */
export const prayersApartFor = (search: string, now: Date = new Date(), from: string | null = PRAYERS_APART_FROM): boolean => {
  const day = rulesDay(search);
  return day ? prayersApartOn(day, from) : prayersApartNow(now, from);
};

/** The same ?day on a link from one rules page to the other, when there is one. */
export const withRulesDay = (to: string, search: string): string => {
  const day = rulesDay(search);
  return day ? `${to}?day=${day}` : to;
};

/** "Every day counts" on the website's home and after an event (two lines; the event page joins them). */
export const everyDayLine = (now: Date = new Date(), from: string | null = PRAYERS_APART_FROM, compulsory = PRAYERS_COMPULSORY): string => (prayersApartNow(now, from)
  ? `Your five prayers, and small tasks around them.\n${compulsory ? 'Tick all five, and 80% of your tasks, by 11pm.' : 'Tick off 80% of your tasks by 11pm.'}`
  : 'Small tasks around your five prayers.\nTick off 80% by 11pm.');

/** How it works and Our rules, from the start date (members asked). Excused days are seen only by the sister herself. */
export const EXCUSED_LINE = 'Sisters who aren’t praying are covered: they turn on Excused days, and only they can see it.';
