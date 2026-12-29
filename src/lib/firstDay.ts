/**
 * NEWCOMERS (Reviewer, #830 25 Dec): a sign-up's first counted day is never before the open season's first day (1 January
 * 2027). Until then they practise. These words show only while that day is more than a day away; from then on, the usual
 * words again by themselves.
 */

/** "Friday 1 January" when `firstDay` is after tomorrow, else null. Both are YYYY-MM-DD on the member's own clock. */
export function laterFirstDay(firstDay: string | null | undefined, today: string): string | null {
  if (!firstDay || !today) return null;
  const tomorrow = new Date(`${today}T12:00:00Z`);
  if (Number.isNaN(tomorrow.getTime())) return null; // DAY-KEY: a line of words never stops the page
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  if (firstDay <= tomorrow.toISOString().slice(0, 10)) return null;
  return new Date(`${firstDay}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

export const practiseLine = (day: string) => `Your first day is ${day}. Until then, practise: nothing counts against you.`;
