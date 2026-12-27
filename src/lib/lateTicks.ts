import { formatDateTimeIn, formatTimeIn } from './time';
import type { LateTicks } from './undoMissed';

// SYNC-LATER part B: the words for Admin → Missed days → Ticks that arrived late.
/** "4 ticks · made 7:10pm–9:40pm · arrived Sun 27 Dec, 4:58am · the day counts". Times in the admin's own zone. */
export function lateLine(l: LateTicks): string {
  const made = formatTimeIn(new Date(l.made_from)) + (l.made_to !== l.made_from ? `–${formatTimeIn(new Date(l.made_to))}` : '');
  const counts = l.status === 'met' || l.status === 'perfect' ? ' · the day counts' : l.status === 'missed' ? ' · still missed' : '';
  return `${l.ticks === 1 ? '1 tick' : `${l.ticks} ticks`} · made ${made} · arrived ${formatDateTimeIn(new Date(l.arrived))}${counts}`;
}

/** How many lines arrived in the last 7 days, for the card on Missed days. */
export const lateThisWeek = (late: LateTicks[], now = Date.now()) => late.filter((l) => now - Date.parse(l.arrived) <= 7 * 86_400_000).length;

