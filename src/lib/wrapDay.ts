/** YEAR-WRAP: when the Wrap is offered. On its own, as Today asks it and Today's first download is kept small. */

/** The year a Wrap is about: in January the one that has just ended, else this one. */
export const wrapYear = (today: Date) => today.getFullYear() - (today.getMonth() === 0 ? 1 : 0);

/** Today's card: from 31 December to 10 January, for anyone who was here before the year ended. The year, or null. */
export function wrapOnToday(day: string, joinedAt: string | undefined): number | null {
  const [year, rest] = [Number(day.slice(0, 4)), day.slice(5)];
  const wrap = rest === '12-31' ? year : rest <= '01-10' ? year - 1 : null;
  // Joined in Lagos time, near enough for the hour around midnight: 1 January there starts at 23:00 UTC.
  return wrap && joinedAt && Date.parse(joinedAt) < Date.UTC(wrap, 11, 31, 23) ? wrap : null;
}
