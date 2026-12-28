/**
 * DAY-KEY (Sentry WMT-V2-APP-F, 28 Dec): the date on a clock as "2026-12-28", the member's zone or this device's when none
 * is given. Built from its parts, never from how a locale writes a date: 'en-CA' isn't written year first on every phone,
 * and one that wrote it another way couldn't open Welcome.
 */
export function dayKey(at: Date | number, timeZone?: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, calendar: 'gregory', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const get = (type: string, digits: number) => (parts.find((p) => p.type === type)?.value ?? '').padStart(digits, '0');
  return `${get('year', 4)}-${get('month', 2)}-${get('day', 2)}`;
}
