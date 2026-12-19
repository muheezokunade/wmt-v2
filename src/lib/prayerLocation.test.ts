import { describe, expect, it, vi } from 'vitest';
import { prayerTimesUrl } from './prayer';
import { LocateError, asksForLocation, locateRounded, locationLabel, prayerPlaceOf, roundCoord, shareMyLocation, todayIn } from './prayerLocation';

const timings = { Fajr: '05:31', Dhuhr: '12:40', Asr: '15:58', Maghrib: '18:39', Isha: '19:51' };
const aladhan = (tz = 'Africa/Lagos') => vi.fn(async () => new Response(JSON.stringify({ data: { timings, meta: { timezone: tz } } })));
const geo = (result: { lat: number; lng: number } | { code: number }) => ({
  getCurrentPosition: vi.fn((ok: PositionCallback, fail?: PositionErrorCallback | null, options?: PositionOptions) => {
    expect(options).toMatchObject({ enableHighAccuracy: false });
    if ('code' in result) fail?.({ code: result.code, message: '', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
    else ok({ coords: { latitude: result.lat, longitude: result.lng } } as GeolocationPosition);
  }),
});

describe('SALAH-LOC: rounding before anything leaves the phone', () => {
  it('rounds to 2 decimals (about 1 km)', () => {
    expect(roundCoord(6.524379)).toBe(6.52);
    expect(roundCoord(3.379206)).toBe(3.38);
    expect(roundCoord(-33.868820)).toBe(-33.87);
  });
  it('asks the phone once, at low accuracy, and rounds what it says', async () => {
    const g = geo({ lat: 6.524379, lng: 3.379206 });
    await expect(locateRounded(g)).resolves.toEqual({ lat: 6.52, lng: 3.38 });
    expect(g.getCurrentPosition).toHaveBeenCalledTimes(1);
  });
});

describe('SALAH-LOC: Aladhan by position', () => {
  it('uses timings with latitude and longitude, never more than 2 decimals, and keeps her method', () => {
    expect(prayerTimesUrl({ city: '', country: '', method: 4, lat: 6.524379, lng: 3.379206 }, '2027-03-10'))
      .toBe('https://api.aladhan.com/v1/timings/10-03-2027?latitude=6.52&longitude=3.38&method=4');
  });
  it('still uses the city when there is no position', () => {
    expect(prayerTimesUrl({ city: 'Lagos', country: 'Nigeria', method: 3 }, '2027-03-10'))
      .toBe('https://api.aladhan.com/v1/timingsByCity/10-03-2027?city=Lagos&country=Nigeria&method=3');
  });
});

describe('SALAH-LOC: when location can’t be used, she is told and nothing changes', () => {
  it.each([[1, 'denied'], [2, 'unavailable'], [3, 'timeout']] as const)('the phone says %i: %s', async (code, reason) => {
    await expect(locateRounded(geo({ code }))).rejects.toMatchObject({ reason });
  });
  it('a browser without location', async () => {
    await expect(locateRounded(undefined)).rejects.toMatchObject({ reason: 'unsupported' });
  });
  it('permission refused: nothing is saved', async () => {
    const save = vi.fn();
    await expect(shareMyLocation('u1', 3, '2027-03-10', { locate: () => locateRounded(geo({ code: 1 })), online: () => true, save, fetcher: aladhan() }))
      .rejects.toMatchObject({ reason: 'denied' });
    expect(save).not.toHaveBeenCalled();
  });
  it('offline: the phone isn’t even asked, and nothing is saved', async () => {
    const locate = vi.fn(); const save = vi.fn();
    await expect(shareMyLocation('u1', 3, '2027-03-10', { locate, online: () => false, save })).rejects.toMatchObject({ reason: 'offline' });
    expect(locate).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
  it('Aladhan can’t be reached: nothing is saved, so her city and cached times stay', async () => {
    const save = vi.fn();
    const down = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    await expect(shareMyLocation('u2', 3, '2027-03-11', { locate: async () => ({ lat: 1.23, lng: 4.56 }), online: () => true, save, fetcher: down as unknown as typeof fetch }))
      .rejects.toBeInstanceOf(LocateError);
    expect(save).not.toHaveBeenCalled();
  });
});

describe('SALAH-LOC: saving and using it', () => {
  it('saves only the rounded position and the place’s time zone', async () => {
    const save = vi.fn(async () => undefined);
    const got = await shareMyLocation('u3', 3, '2027-03-12', { locate: async () => ({ lat: 9.0579, lng: 7.4951 }), online: () => true, save, fetcher: aladhan() });
    expect(save).toHaveBeenCalledWith({ user_id: 'u3', lat: 9.06, lng: 7.5, tz: 'Africa/Lagos' });
    expect(got).toEqual({ lat: 9.06, lng: 7.5, label: 'Near you', tz: 'Africa/Lagos' });
  });
  it('her location wins over her city; with neither there are no times', () => {
    const profile = { id: 'u', prayer_city: 'Lagos', prayer_country: 'Nigeria', prayer_method: 4 } as never;
    expect(prayerPlaceOf(profile, { lat: 9.06, lng: 7.5, label: 'Near you', tz: null })).toEqual({ city: '', country: '', method: 4, lat: 9.06, lng: 7.5 });
    expect(prayerPlaceOf(profile, null)).toEqual({ city: 'Lagos', country: 'Nigeria', method: 4 });
    expect(prayerPlaceOf({ id: 'u' } as never, null)).toBeNull();
  });
  it('is shown as "Near you" and its time zone, never an address', () => {
    expect(locationLabel({ label: 'Near you', tz: 'America/New_York' })).toBe('Near you · New York time');
    expect(locationLabel({ label: 'Near you', tz: null })).toBe('Near you');
  });
  it('works out today on her clock', () => {
    expect(todayIn('Africa/Lagos', new Date('2027-03-10T23:30:00Z'))).toBe('2027-03-11');
  });
});

describe('SALAH-LOC: no request for a preview user', () => {
  it('asks the database only for a real (UUID) account, never for a preview user like "me" (Claude 4, 19 Dec)', () => {
    expect(asksForLocation('me')).toBe(false);
    expect(asksForLocation(null)).toBe(false);
    expect(asksForLocation('5a100000-0000-4000-8000-0000000000e1')).toBe(true);
  });
});
