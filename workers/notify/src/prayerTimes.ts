import { prayerTimesUrl } from '../../../src/lib/prayerUrl';
import type { Env } from './sender';

/**
 * SALAH-ALERTS: once a minute, fetch the prayer times the database has asked for (private.prayer_wanted) from Aladhan,
 * the same address Today uses, and save them by place. At most PLACES_PER_RUN places a run: 1 call to ask, 1 per place
 * and 1 to save, so the minute stays inside its 50 outside requests (extraRuns.ts). Places only: never a person.
 */
export const PLACES_PER_RUN = 1;
export const prayerRequests = (wanted: number) => (wanted > 0 ? 2 + wanted : 1);

export type Wanted = { place_key: string; day: string; lat: number | string | null; lng: number | string | null; city: string | null; country: string | null; method: number };
export type Found =
  | { place_key: string; day: string; tz: string; fajr: string; dhuhr: string; asr: string; maghrib: string; isha: string }
  | { place_key: string; day: string; failed: true };

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const headers = (key: string): Record<string, string> =>
  key.startsWith('sb_')
    ? { apikey: key, 'Content-Type': 'application/json' }
    : { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

async function rpc(env: Env, name: string, args: Record<string, unknown>, fetcher: typeof fetch): Promise<unknown> {
  const response = await fetcher(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', headers: headers(env.SUPABASE_SERVICE_KEY), body: JSON.stringify(args) });
  if (!response.ok) throw new Error(`${name} failed: HTTP ${response.status}`);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

/** The address for one wanted place and day: by rounded position, or by city, with its method. */
export function wantedUrl(w: Wanted): string | null {
  if (!DAY.test(w.day)) return null;
  const lat = w.lat === null ? NaN : Number(w.lat);
  const lng = w.lng === null ? NaN : Number(w.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) return prayerTimesUrl({ city: '', country: '', method: w.method, lat, lng }, w.day);
  if (w.city && w.country) return prayerTimesUrl({ city: w.city, country: w.country, method: w.method }, w.day);
  return null;
}

/** Aladhan's answer as the five times on the place's own clock, or null when it isn't one. */
export function parseTimes(json: unknown): Omit<Extract<Found, { tz: string }>, 'place_key' | 'day'> | null {
  const data = (json as { data?: { timings?: Record<string, string>; meta?: { timezone?: string } } } | null)?.data;
  const t = data?.timings;
  const tz = data?.meta?.timezone;
  if (!t || !tz) return null;
  const hhmm = (v: string | undefined) => (v ?? '').slice(0, 5); // Aladhan sometimes adds " (WAT)"
  const times = { tz, fajr: hhmm(t.Fajr), dhuhr: hhmm(t.Dhuhr), asr: hhmm(t.Asr), maghrib: hhmm(t.Maghrib), isha: hhmm(t.Isha) };
  if (![times.fajr, times.dhuhr, times.asr, times.maghrib, times.isha].every((v) => HHMM.test(v))) return null;
  // ALADHAN-DOWN (Reviewer, #830 28 Dec 06:50): times out of order are nonsense and never sent (save_prayer_days checks it
  // again). Isha may fall after midnight, before Fajr. "HH:MM" strings compare in time order.
  const ordered = times.fajr < times.dhuhr && times.dhuhr < times.asr && times.asr < times.maghrib
    && (times.isha > times.maghrib || times.isha < times.fajr);
  return ordered ? times : null;
}

export type PrayerRun = { wanted: number; saved: number; failed: number; requests: number };

/** One minute's fetching. Never throws for Aladhan: a place it didn't answer is reported as failed and tried again later. */
export async function fetchWantedTimes(env: Env, fetcher: typeof fetch = fetch, limit = PLACES_PER_RUN): Promise<PrayerRun> {
  const wanted = ((await rpc(env, 'prayer_days_wanted', { p_limit: limit }, fetcher)) ?? []) as Wanted[];
  const run: PrayerRun = { wanted: wanted.length, saved: 0, failed: 0, requests: 1 };
  if (wanted.length === 0) return run;
  const found: Found[] = [];
  for (const w of wanted.slice(0, limit)) {
    const url = wantedUrl(w);
    let times: ReturnType<typeof parseTimes> = null;
    if (url) {
      run.requests += 1;
      try {
        const response = await fetcher(url, { signal: AbortSignal.timeout(5000) });
        if (response.ok) times = parseTimes(await response.json());
      } catch {
        times = null;
      }
    }
    if (times) {
      found.push({ place_key: w.place_key, day: w.day, ...times });
      run.saved += 1;
    } else {
      found.push({ place_key: w.place_key, day: w.day, failed: true });
      run.failed += 1;
    }
  }
  run.requests += 1;
  await rpc(env, 'save_prayer_days', { p_rows: found }, fetcher);
  return run;
}
