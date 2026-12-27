/**
 * PRAYERS-APART (Muheez, via the Reviewer, #830 27 Dec): from its start date the five prayers stand on their own. All
 * five that are due must be ticked, and the 80% comes from a member's own actions only. The words on the website, Terms,
 * Welcome and Our rules change from that day.
 *
 * The date is a build setting, VITE_PRAYERS_APART_FROM (the repository variable PRAYERS_APART_FROM), set by the Reviewer
 * together with the database's space_settings.prayers_apart_from. Empty, every page reads exactly as before.
 */
export function prayersApartFrom(): string | null {
  const from = import.meta.env.VITE_PRAYERS_APART_FROM ?? '';
  return /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : null;
}

/** The calendar day in WMT's own time zone (Lagos): the public pages go by it. */
export function wmtDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Whether the new rule's words apply on this day (YYYY-MM-DD). */
export function prayersApartOn(day: string, from: string | null = prayersApartFrom()): boolean {
  return Boolean(from && day >= from);
}

/** For the public pages: from the start date, in Lagos. */
export const prayersApartNow = (now: Date = new Date()): boolean => prayersApartOn(wmtDay(now));

/** "Every day counts" on the website's home and after an event (two lines; the event page joins them). */
export const everyDayLine = (now: Date = new Date()): string => (prayersApartNow(now)
  ? 'All five prayers, and small tasks around them.\nTick all five and 80% of your tasks by 11pm.'
  : 'Small tasks around your five prayers.\nTick off 80% by 11pm.');
