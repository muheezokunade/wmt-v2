import { useQuery } from '@tanstack/react-query';
import { fetchPrayerTimes, type PrayerPlace } from './prayer';
import { isSupabaseConfigured, supabase } from './supabase';
import type { Profile } from './you';

/**
 * SALAH-LOC (Muheez, 18 Dec): prayer times from the phone's location.
 * The phone is asked once, at low accuracy, only when the member taps "Use my location". Its position is rounded to
 * 2 decimals (about 1 km) here, before it goes anywhere. Aladhan works out the times from that, and only the rounded
 * position and the place's time zone are kept (public.prayer_locations, her own row). Typing a city replaces it.
 */
export type PrayerLocation = { lat: number; lng: number; label: string; tz: string | null };
export type LocateFailure = 'unsupported' | 'denied' | 'unavailable' | 'timeout' | 'offline';

export class LocateError extends Error {
  constructor(readonly reason: LocateFailure) { super(reason); this.name = 'LocateError'; }
}

/** What the member is told when it doesn't work. The city box always still works. */
export const LOCATE_MESSAGE: Record<LocateFailure, string> = {
  unsupported: "This browser can't share your location. Type your city instead.",
  denied: 'Location is turned off for WMT. Type your city instead, or allow location in your browser settings.',
  unavailable: "Your phone couldn't find where you are. Type your city instead.",
  timeout: 'Finding your location took too long. Try again, or type your city.',
  offline: "You're offline, so your prayer times stay as they are. Try again when you're back online.",
};

/** 2 decimals, about 1.1 km at the equator: close enough for prayer times, too coarse to find a home. */
export const roundCoord = (value: number) => Math.round(value * 100) / 100;

type Geo = Pick<Geolocation, 'getCurrentPosition'>;

/** One low-accuracy reading, rounded. Never watched, never kept on the phone. */
export function locateRounded(geo: Geo | undefined = typeof navigator !== 'undefined' ? navigator.geolocation : undefined, timeoutMs = 15_000): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!geo) { reject(new LocateError('unsupported')); return; }
    geo.getCurrentPosition(
      (position) => resolve({ lat: roundCoord(position.coords.latitude), lng: roundCoord(position.coords.longitude) }),
      (error) => reject(new LocateError(error.code === 1 ? 'denied' : error.code === 3 ? 'timeout' : 'unavailable')),
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 30 * 60_000 },
    );
  });
}

export const prayerLocationKey = (userId: string | null) => ['prayer-location', userId] as const;

/** Only a real account (a UUID) has a saved location to ask for: a preview's sample user ("me") never does. */
export const asksForLocation = (userId: string | null): userId is string =>
  Boolean(userId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId));

/** Her saved location (own row by RLS), or null. */
export function usePrayerLocation(userId: string | null) {
  return useQuery({
    queryKey: prayerLocationKey(userId),
    enabled: asksForLocation(userId) && isSupabaseConfigured,
    queryFn: async (): Promise<PrayerLocation | null> => {
      const { data, error } = await supabase().from('prayer_locations').select('lat, lng, label, tz').eq('user_id', userId as string).maybeSingle();
      if (error) throw error;
      return data ? { lat: Number(data.lat), lng: Number(data.lng), label: data.label as string, tz: (data.tz as string | null) ?? null } : null;
    },
  });
}

/** The place her times come from: her location if she chose it, else her city, else none. */
export function prayerPlaceOf(profile: Profile | null | undefined, location: PrayerLocation | null | undefined): PrayerPlace | null {
  const method = profile?.prayer_method ?? 3;
  if (location) return { city: '', country: '', method, lat: location.lat, lng: location.lng };
  if (profile?.prayer_city && profile.prayer_country) return { city: profile.prayer_city, country: profile.prayer_country, method };
  return null;
}

export function usePrayerPlace(profile: Profile | null | undefined, userId: string | null): PrayerPlace | null {
  return prayerPlaceOf(profile, usePrayerLocation(userId).data);
}

/** "Near you · Lagos time", from the place's time zone. Never an address. */
export function locationLabel(location: Pick<PrayerLocation, 'label' | 'tz'>): string {
  const city = location.tz?.split('/').pop()?.replace(/_/g, ' ');
  return city ? `${location.label} · ${city} time` : location.label;
}

/**
 * "Use my location": find her (rounded), check Aladhan answers for today there (and learn its time zone), then keep
 * the rounded position. If anything fails, nothing is saved and her city and cached times stay as they were.
 */
export async function shareMyLocation(userId: string, method: number, day: string, deps: {
  locate?: () => Promise<{ lat: number; lng: number }>; online?: () => boolean; fetcher?: typeof fetch;
  save?: (row: { user_id: string; lat: number; lng: number; tz: string | null }) => Promise<void>;
} = {}): Promise<PrayerLocation> {
  const online = deps.online ?? (() => typeof navigator === 'undefined' || navigator.onLine !== false);
  if (!online()) throw new LocateError('offline');
  const { lat, lng } = await (deps.locate ?? (() => locateRounded()))();
  let tz: string | null;
  try {
    const times = await fetchPrayerTimes({ city: '', country: '', method, lat, lng }, day, deps.fetcher);
    if (times.stale) throw new Error('stale');
    tz = times.tz ?? null;
  } catch {
    throw new LocateError('offline');
  }
  const row = { user_id: userId, lat: roundCoord(lat), lng: roundCoord(lng), tz };
  // Kept through save_prayer_location, which rounds again and only ever writes her own row.
  await (deps.save ?? (async (r) => {
    const { error } = await supabase().rpc('save_prayer_location', { p_lat: r.lat, p_lng: r.lng, p_tz: r.tz });
    if (error) throw error;
  }))(row);
  return { lat: row.lat, lng: row.lng, label: 'Near you', tz };
}

/** Back to the city: her location is removed (her own row only). */
export async function clearPrayerLocation(): Promise<void> {
  const { error } = await supabase().rpc('clear_prayer_location');
  if (error) throw error;
}

/** Today's date (YYYY-MM-DD) on the member's clock. */
export function todayIn(zone: string | null | undefined, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: zone || 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}
