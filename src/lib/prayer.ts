import { useQuery } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from './supabase';

/**
 * Prayer times for Today's arc (G-17; 07 C3), from the free Aladhan API, by the member's city and
 * calculation method. Cached in the browser per day; if the API is down, the last times for the
 * same city and method are used (they shift by only a minute or two a day).
 */
export type PrayerKey = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
/** `tz`: the city's own time zone (Aladhan's meta.timezone), the clock the times are on. */
export type PrayerTimes = { day: string; stale: boolean; tz?: string } & Record<PrayerKey, string>;
/**
 * Where the times are worked out: a city the member typed, or (SALAH-LOC) her position rounded on the phone to 2
 * decimals (about 1 km). With `lat` and `lng` the position is used and the city is ignored.
 */
export type PrayerPlace = { city: string; country: string; method: number; lat?: number; lng?: number };
export const hasCoords = (p: PrayerPlace): p is PrayerPlace & { lat: number; lng: number } =>
  typeof p.lat === 'number' && typeof p.lng === 'number' && Number.isFinite(p.lat) && Number.isFinite(p.lng);

export const METHODS: Array<{ id: number; name: string }> = [
  { id: 3, name: 'Muslim World League' },
  { id: 5, name: 'Egyptian General Authority of Survey' },
  { id: 4, name: 'Umm Al-Qura University, Makkah' },
  { id: 2, name: 'Islamic Society of North America (ISNA)' },
  { id: 1, name: 'University of Islamic Sciences, Karachi' },
  { id: 15, name: 'Moonsighting Committee Worldwide' },
  { id: 8, name: 'Gulf Region' },
  { id: 13, name: 'Diyanet, Turkey' },
];

export const PRAYERS: Array<{ key: PrayerKey; label: string }> = [
  { key: 'fajr', label: 'Fajr' },
  { key: 'dhuhr', label: 'Dhuhr' },
  { key: 'asr', label: 'Asr' },
  { key: 'maghrib', label: 'Maghrib' },
  { key: 'isha', label: 'Isha' },
];

/** D-19: on a Friday, Dhuhr is shown as Jumu'ah (the arc's label; the action says "Jumu'ah or Dhuhr"). */
export function isFriday(day: string): boolean {
  return new Date(`${day}T12:00:00Z`).getUTCDay() === 5;
}
export function prayersFor(day: string | null | undefined): Array<{ key: PrayerKey; label: string }> {
  return day && isFriday(day) ? PRAYERS.map((p) => (p.key === 'dhuhr' ? { ...p, label: "Jumu'ah" } : p)) : PRAYERS;
}

const CACHE = 'wmt.prayer-times.v1';
type Cache = Record<string, Omit<PrayerTimes, 'stale'>>;
const placeKey = (p: PrayerPlace) => hasCoords(p)
  ? `@${p.lat.toFixed(2)},${p.lng.toFixed(2)}|${p.method}`
  : `${p.city.trim().toLowerCase()}|${p.country.trim().toLowerCase()}|${p.method}`;

/** Aladhan's address for a day's times: by position (SALAH-LOC) or by city, always with her calculation method. */
export function prayerTimesUrl(place: PrayerPlace, day: string): string {
  const [y, m, d] = day.split('-');
  if (hasCoords(place)) {
    // Never more than 2 decimals leave the phone, whatever the caller passed.
    return `https://api.aladhan.com/v1/timings/${d}-${m}-${y}?latitude=${place.lat.toFixed(2)}&longitude=${place.lng.toFixed(2)}&method=${place.method}`;
  }
  return `https://api.aladhan.com/v1/timingsByCity/${d}-${m}-${y}?city=${encodeURIComponent(place.city.trim())}&country=${encodeURIComponent(place.country.trim())}&method=${place.method}`;
}

function readCache(): Cache {
  try {
    return JSON.parse(window.localStorage.getItem(CACHE) ?? '{}') as Cache;
  } catch {
    return {};
  }
}
function writeCache(cache: Cache): void {
  try {
    window.localStorage.setItem(CACHE, JSON.stringify(cache));
  } catch {
    // Storage blocked: times are fetched each time.
  }
}

const hhmm = (s: string) => s.slice(0, 5); // Aladhan sometimes adds " (WAT)"

export async function fetchPrayerTimes(place: PrayerPlace, day: string, fetcher: typeof fetch = fetch): Promise<PrayerTimes> {
  const url = prayerTimesUrl(place, day);
  const key = placeKey(place);
  // G-17 (audit, 6 Dec): cached daily. Today's times for this place are read first; Aladhan only once a day.
  const cached = readCache()[key];
  if (cached?.day === day) return { ...cached, stale: false };
  try {
    const response = await fetcher(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const json = (await response.json()) as { data?: { timings?: Record<string, string>; meta?: { timezone?: string } } };
    const t = json.data?.timings;
    if (!t?.Fajr || !t.Isha) throw new Error('no timings');
    const tz = json.data?.meta?.timezone;
    const times = { day, fajr: hhmm(t.Fajr), dhuhr: hhmm(t.Dhuhr ?? ''), asr: hhmm(t.Asr ?? ''), maghrib: hhmm(t.Maghrib ?? ''), isha: hhmm(t.Isha), ...(tz ? { tz } : {}) };
    writeCache({ ...readCache(), [key]: times });
    return { ...times, stale: false };
  } catch (err) {
    const last = readCache()[key];
    if (last) return { ...last, stale: last.day !== day };
    throw err;
  }
}

/** Which place a set of times belongs to (city or position, and the method). */
export const prayerPlaceKey = (place: PrayerPlace | null): string | null => (place ? placeKey(place) : null);

/**
 * PRAYER-STILL (Reviewer, #830 27 Dec): the last times this phone had for this same place, from any day. Today uses them
 * only to put its list in order before today's arrive (they move by a minute or two a day); they are never shown as
 * today's. Another place's times are never used.
 */
export function lastKnownTimes(place: PrayerPlace | null): PrayerTimes | null {
  return lastKnownTimesFor(prayerPlaceKey(place));
}

/** The same, by the place's key (a remembered place, before the location has loaded). */
export function lastKnownTimesFor(key: string | null): PrayerTimes | null {
  if (!key) return null;
  const known = readCache()[key];
  return known?.fajr && known.isha ? { ...known, stale: true } : null;
}

/** The member's times for a day, or null when they haven't set a city. */
export function usePrayerTimes(place: PrayerPlace | null, day: string | null) {
  return useQuery({
    queryKey: ['prayer-times', place ? placeKey(place) : 'none', day],
    enabled: Boolean(place && day),
    staleTime: 6 * 60 * 60 * 1000,
    retry: 1,
    queryFn: () => fetchPrayerTimes(place as PrayerPlace, day as string),
  });
}

export const toHours = (hhmmValue: string) => {
  const [h, m] = hhmmValue.split(':').map(Number);
  return (h ?? 0) + (m ?? 0) / 60;
};

/** D-14: the member's built-in prayers and which are MUST (latest version of each, own rows by RLS). */
export const salahMustKey = (spaceId: string, userId: string | null) => ['salah-must', spaceId, userId] as const;

export function useSalahMust(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: salahMustKey(spaceId, userId),
    enabled: Boolean(userId) && isSupabaseConfigured,
    queryFn: async (): Promise<Partial<Record<PrayerKey, boolean>>> => {
      const { data, error } = await supabase()
        .from('tasks')
        .select('builtin, must')
        .eq('space_id', spaceId)
        .eq('owner_id', userId as string)
        .not('builtin', 'is', null)
        .is('effective_to', null);
      if (error) throw error;
      return Object.fromEntries(((data ?? []) as Array<{ builtin: PrayerKey; must: boolean }>).map((r) => [r.builtin, r.must]));
    },
  });
}

/** Marks a built-in prayer MUST or not, from tomorrow. */
export async function setSalahMust(spaceId: string, prayer: PrayerKey, must: boolean): Promise<void> {
  const { error } = await supabase().rpc('set_salah_must', { p_space: spaceId, p_prayer: prayer, p_must: must });
  if (error) throw new Error(error.message);
}

/** Minutes a zone is ahead of UTC at an instant. */
function offsetMinutes(zone: string, at: number): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(at)).reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return (Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!) - Math.floor(at / 60_000) * 60_000) / 60_000;
}

/**
 * G-17 (audit, 6 Dec): the times on the member's own clock. Aladhan gives them on the city's clock, but
 * Today's arc runs on the member's time zone, so a London member left on Lagos time saw prayers an hour off.
 */
export function inZone(times: PrayerTimes, zone: string): PrayerTimes {
  if (!times.tz || times.tz === zone) return times;
  const [y, m, d] = times.day.split('-').map(Number);
  const shift = (value: string) => {
    const [h, mi] = value.split(':').map(Number);
    if (h === undefined || mi === undefined || Number.isNaN(h)) return value;
    const guess = Date.UTC(y!, m! - 1, d!, h, mi);
    const instant = guess - offsetMinutes(times.tz!, guess) * 60_000;
    const local = instant + offsetMinutes(zone, instant) * 60_000;
    const clock = new Date(local);
    return `${String(clock.getUTCHours()).padStart(2, '0')}:${String(clock.getUTCMinutes()).padStart(2, '0')}`;
  };
  const out = { ...times, tz: zone };
  for (const p of PRAYERS) out[p.key] = shift(times[p.key]);
  return out;
}
