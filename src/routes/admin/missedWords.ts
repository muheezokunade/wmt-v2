import type { QueueItem } from '../../lib/adminMissed';
import { naira } from '../../lib/missed';
import type { MissedReason } from '../../lib/today';

/** The words the missed-day list and the open item share. */
export const KIND: Record<QueueItem['kind'], string> = { reflection_note: 'Reflection voice note', buddy_note: 'Buddy voice note', donation: 'Donation' };
/** "Buddy voice note from Zainab", "Donation ₦5,000", "Reflection voice note". */
export const whatOwed = (i: Pick<QueueItem, 'kind' | 'amount_kobo' | 'owner'>) =>
  i.kind === 'buddy_note' ? `Buddy voice note from ${i.owner.first_name ?? 'their buddy'}` : i.kind === 'donation' ? `Donation ${naira(i.amount_kobo ?? 0)}` : KIND[i.kind];
export const shortDay = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
/** " (scored 90%)": "Missed · 90%" read as if both could not be true (N-114). */
export const scored = (pct: number | null) => (pct === null ? '' : ` (scored ${pct}%)`);
/** "Missed Fri 1 Jan (scored 33%): not enough was done". ADMIN-WORDS (Reviewer, #830 29 Dec 17:52 and 18:34): a day with none
 *  of the member's own actions ticked says so, as its own page does ("No actions were ticked"), not "(scored 0%): not enough
 *  was done". Not "nothing": from the prayers' start date such a day can have every prayer ticked. */
export const missedHeading = (day: string, pct: number | null, why?: MissedReason | null) =>
  why === 'under' && pct === 0 ? `Missed ${shortDay(day)}: no actions were ticked`
    : `Missed ${shortDay(day)}${scored(pct)}${why ? `: ${WHY[why]}` : ''}`;
/** WHY-MISSED: why the day closed as missed, as the close decided it. An admin reads that a MUST was left open, never which. */
// PRAYERS-APART: 'compulsory' from the start date, for an own MUST or a prayer alike; 'prayer' is only ever the member's.
export const WHY: Record<MissedReason, string> = { must: 'a MUST was left open', overdue: 'something was overdue', under: 'not enough was done',
  compulsory: 'a compulsory action was left undone', prayer: 'a compulsory action was left undone' };
