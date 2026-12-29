/** ARC-NOW: which prayer a running day is in, set only on this very day's real times. */
export type ArcLive = { sunriseHour: number | null } | null | undefined;

/** The arc's prayers, with which one is Fajr, so it can end at sunrise. */
export type ArcPrayer = { label: string; hour: number; time: string; key?: string };

/** "1h 40m", "3h", "25m": never under 1m, and never "now". */
export function inWords(hours: number): string {
  const minutes = Math.max(1, Math.ceil(hours * 60 - 0.01));
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}`;
}

/**
 * ARC-NOW: which prayer the day is in, and the line under the % ("Maghrib in 1h 40m", "Locks in 1h 40m" after Isha). Fajr's
 * time ends at sunrise, so nothing is lit from then until Dhuhr; the line still counts down. Nothing at all once the day
 * has locked, or when `now` isn't given.
 */
export function arcNow(prayers: ArcPrayer[], nowHour: number | null, endHour: number, now: ArcLive): { current: string | null; next: string | null } {
  const timed = prayers.filter((p) => p.time !== '' && Number.isFinite(p.hour)).sort((a, b) => a.hour - b.hour);
  if (!now || nowHour === null || nowHour >= endHour || timed.length === 0) return { current: null, next: null };
  const last = timed.filter((p) => p.hour <= nowHour).pop();
  const fajrOver = last?.key === 'fajr' && (now.sunriseHour !== null ? nowHour >= now.sunriseHour : nowHour - last.hour >= 1);
  const ahead = timed.find((p) => p.hour > nowHour && p.hour < endHour);
  return {
    current: last && !fajrOver ? last.label : null,
    next: `${ahead ? ahead.label : 'Locks'} in ${inWords((ahead?.hour ?? endHour) - nowHour)}`,
  };
}
