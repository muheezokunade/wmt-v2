/**
 * SALAH-ALERTS: where a day's times come from, with nothing else imported, so the app and the notify Worker build the same
 * Aladhan address and the alert shows the minute Today shows.
 */
/**
 * Where the times are worked out: a city the member typed, or (SALAH-LOC) their position rounded on the phone to 2
 * decimals (about 1 km). With `lat` and `lng` the position is used and the city is ignored.
 */
export type PrayerPlace = { city: string; country: string; method: number; lat?: number; lng?: number };
export const hasCoords = (p: PrayerPlace): p is PrayerPlace & { lat: number; lng: number } =>
  typeof p.lat === 'number' && typeof p.lng === 'number' && Number.isFinite(p.lat) && Number.isFinite(p.lng);

export const placeKey = (p: PrayerPlace) => hasCoords(p)
  ? `@${p.lat.toFixed(2)},${p.lng.toFixed(2)}|${p.method}`
  : `${p.city.trim().toLowerCase()}|${p.country.trim().toLowerCase()}|${p.method}`;

/** Aladhan's address for a day's times: by position (SALAH-LOC) or by city, always with their calculation method. */
export function prayerTimesUrl(place: PrayerPlace, day: string): string {
  const [y, m, d] = day.split('-');
  if (hasCoords(place)) {
    // Never more than 2 decimals leave the phone, whatever the caller passed.
    return `https://api.aladhan.com/v1/timings/${d}-${m}-${y}?latitude=${place.lat.toFixed(2)}&longitude=${place.lng.toFixed(2)}&method=${place.method}`;
  }
  return `https://api.aladhan.com/v1/timingsByCity/${d}-${m}-${y}?city=${encodeURIComponent(place.city.trim())}&country=${encodeURIComponent(place.country.trim())}&method=${place.method}`;
}
