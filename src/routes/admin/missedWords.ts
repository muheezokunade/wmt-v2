import type { QueueItem } from '../../lib/adminMissed';

/** The words the missed-day list and the open item share. */
export const KIND: Record<QueueItem['kind'], string> = { reflection_note: 'Reflection voice note', buddy_note: 'Buddy voice note', donation: 'Donation' };
export const shortDay = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
/** " (scored 90%)": "Missed · 90%" read as if both could not be true (N-114). */
export const scored = (pct: number | null) => (pct === null ? '' : ` (scored ${pct}%)`);
