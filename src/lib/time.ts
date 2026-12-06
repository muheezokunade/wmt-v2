/**
 * One way to write a time of day across the app (UI audit 6 Dec, finding 20): "4:00pm", lowercase,
 * no space, minutes always shown. Midnight stays "midnight" where a deadline says it.
 */
export function formatClock(hour: number, minute: number): string {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  return `${h % 12 || 12}:${String(Math.floor(minute)).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`;
}

/** "16:00" or "16:00:00" (database and prayer times) → "4:00pm". */
export function formatHHMM(value: string): string {
  const [h, m] = value.split(':').map(Number);
  return formatClock(h ?? 0, m ?? 0);
}

/** 16.5 (hours since midnight) → "4:30pm". */
export function formatHours(hours: number): string {
  let h = Math.floor(hours);
  let m = Math.round((hours - h) * 60);
  if (m === 60) {
    h += 1;
    m = 0;
  }
  return formatClock(h, m);
}

/** A moment on a clock: the member's zone, or this device's when none is given. */
export function formatTimeIn(at: Date, timeZone?: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return formatClock(h, m);
}

/** "Mon 7 Dec, 11:00pm" (with weekday) or "7 Dec, 11:00pm". */
export function formatDateTimeIn(at: Date, timeZone?: string, weekday = true): string {
  const day = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: weekday ? 'short' : undefined, day: 'numeric', month: 'short' }).format(at);
  return `${day}, ${formatTimeIn(at, timeZone)}`;
}
