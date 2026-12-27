/**
 * PRAYERS-APART (Muheez, via the Reviewer, #830 27 Dec): from 1 January 2027 the five prayers stand on their own. All five
 * that are due must be ticked, and the 80% comes from a member's own actions only. The words on the website, Terms,
 * Welcome and Our rules change from that day; before it, they read exactly as they did.
 *
 * The date is here in the code (Reviewer, 17:32: a repository variable could be forgotten). It is the same date as the
 * database's space_settings.prayers_apart_from.
 */
export const PRAYERS_APART_FROM = '2027-01-01';

/** The calendar day in WMT's own time zone (Lagos): the public pages go by it. */
export function wmtDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Whether the new rule's words apply on this day (YYYY-MM-DD). */
export function prayersApartOn(day: string, from: string | null = PRAYERS_APART_FROM): boolean {
  return Boolean(from && day >= from);
}

/** For the public pages: from the start date, in Lagos. */
export const prayersApartNow = (now: Date = new Date(), from: string | null = PRAYERS_APART_FROM): boolean => prayersApartOn(wmtDay(now), from);

/** "Every day counts" on the website's home and after an event (two lines; the event page joins them). */
export const everyDayLine = (now: Date = new Date(), from: string | null = PRAYERS_APART_FROM): string => (prayersApartNow(now, from)
  ? 'Your five prayers, and small tasks around them.\nTick all five, and 80% of your tasks, by 11pm.'
  : 'Small tasks around your five prayers.\nTick off 80% by 11pm.');

/** How it works and Our rules, from the start date (members asked). Excused days are seen only by the sister herself. */
export const EXCUSED_LINE = 'Sisters who aren’t praying are covered: they turn on Excused days, and only they can see it.';
