import { useEffect, useState, useSyncExternalStore } from 'react';
import { LOOK_CHANGED_EVENT, looksEnabled, readLookChoice, rememberLookClock } from '../lib/looks';
import { inZone, usePrayerTimes } from '../lib/prayer';
import type { Profile } from '../lib/you';

function subscribeChoice(update: () => void) {
  if (!looksEnabled) return () => {};
  window.addEventListener(LOOK_CHANGED_EVENT, update);
  window.addEventListener('storage', update);
  return () => {
    window.removeEventListener(LOOK_CHANGED_EVENT, update);
    window.removeEventListener('storage', update);
  };
}

export function useLookChoice() {
  return useSyncExternalStore(subscribeChoice, readLookChoice);
}

function dayIn(now: Date, zone?: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function useLookPrayers(profile: Profile | null | undefined) {
  const auto = useLookChoice() === 'auto';
  const [now, setNow] = useState(() => new Date());
  const afterZoneChange = profile?.time_zone_from && now.getTime() >= Date.parse(profile.time_zone_from);
  const zone = (afterZoneChange ? profile.time_zone_next : null) || profile?.time_zone;
  const day = dayIn(now, zone);
  const place = profile?.prayer_city && profile.prayer_country
    ? { city: profile.prayer_city, country: profile.prayer_country, method: profile.prayer_method ?? 3 } : null;
  const query = usePrayerTimes(auto ? place : null, auto ? day : null);
  const { data, isError } = query;
  const hasPlace = Boolean(place);

  useEffect(() => {
    if (!auto) return;
    const update = () => setNow(new Date());
    update();
    const timer = window.setInterval(update, 60_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [auto]);

  useEffect(() => {
    if (!auto || !profile) return;
    if (hasPlace && !data && !isError) return; // Keep last known times while refreshing.
    try {
      if (data && !data.stale && hasPlace) {
        const times = zone ? inZone(data, zone) : data;
        rememberLookClock({ fajr: times.fajr, maghrib: times.maghrib, tz: times.tz ?? zone });
      } else {
        rememberLookClock({ tz: zone });
      }
    } catch {
      rememberLookClock({ tz: zone });
    }
  }, [auto, data, isError, hasPlace, profile, zone]);
}
