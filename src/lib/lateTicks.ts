import { formatDateTimeIn, formatTimeIn } from './time';
import type { LateTicks } from './undoMissed';

// SYNC-LATER part B: the words for Admin → Missed days → Ticks that arrived late.
/** Two short sentences for a row (Reviewer, c614): "4 ticks, made 7:10pm to 9:40pm" and "Arrived Sun 27 Dec, 5:40am. The day counts."
 *  Times in the admin's own zone. */
export function lateLines(l: LateTicks): [string, string] {
  const made = formatTimeIn(new Date(l.made_from)) + (l.made_to !== l.made_from ? ` to ${formatTimeIn(new Date(l.made_to))}` : '');
  const after = l.status === 'counts' ? ' The day counts.' : l.status === 'missed' ? ' Still a missed day.' : '';
  return [`${l.ticks === 1 ? '1 tick' : `${l.ticks} ticks`}, made ${made}`, `Arrived ${formatDateTimeIn(new Date(l.arrived))}.${after}`];
}

/** How many lines arrived in the last 7 days, for the card on Missed days. */
export const lateThisWeek = (late: LateTicks[], now = Date.now()) => late.filter((l) => now - Date.parse(l.arrived) <= 7 * 86_400_000).length;

