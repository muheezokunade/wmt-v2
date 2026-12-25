/** RANTS-PAGE: when a comment was sent, short on screen ("Just now", "52m", "2h", "Yesterday", "24 Dec") and in full for a
 *  screen reader ("Thursday, 24 December 2026, 9:30pm"). In the reader's own zone. */
export function commentTime(iso: string, now = Date.now(), timeZone?: string): { short: string; full: string } {
  const at = Date.parse(iso);
  const mins = Math.max(0, Math.floor((now - at) / 60_000));
  const day = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(ms));
  const full = `${new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(new Date(at))}, ${
    new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone }).format(new Date(at)).replace(/\s/g, '').toLowerCase()}`;
  let short: string;
  if (mins < 1) short = 'Just now';
  else if (mins < 60) short = `${mins}m`;
  else if (day(at) === day(now)) short = `${Math.floor(mins / 60)}h`;
  else if (day(at) === day(now - 86_400_000)) short = 'Yesterday';
  else short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone }).format(new Date(at));
  return { short, full };
}

/** RANTS-PAGE: a photo frame takes the photo's own shape between 1.91:1 (wide) and 4:5 (tall); older photos are 4:5. */
export function frameShape(size?: { w: number; h: number }): number {
  if (!size || !size.w || !size.h) return 4 / 5;
  return Math.min(1.91, Math.max(4 / 5, size.w / size.h));
}
