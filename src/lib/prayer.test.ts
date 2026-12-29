import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPrayerTimes, inZone, isFriday, lastKnownTimes, placeNotFound, prayerPlaceKey, prayersFor, toHours } from './prayer';

beforeEach(() => window.localStorage.clear());

const LAGOS = { city: 'Lagos', country: 'Nigeria', method: 3 };
const ok = (timings: Record<string, string>) =>
  vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 200, data: { timings } }), { status: 200 }));

describe('prayer times (G-17)', () => {
  it('asks Aladhan for the city, date and method, and reads the five prayers', async () => {
    const fetcher = ok({ Fajr: '05:29', Sunrise: '06:43', Dhuhr: '12:36', Asr: '15:59', Maghrib: '18:29', Isha: '19:39 (WAT)' });
    const times = await fetchPrayerTimes(LAGOS, '2026-12-03', fetcher as unknown as typeof fetch);
    expect(fetcher).toHaveBeenCalledWith('https://api.aladhan.com/v1/timingsByCity/03-12-2026?city=Lagos&country=Nigeria&method=3');
    expect(times).toEqual({ day: '2026-12-03', fajr: '05:29', dhuhr: '12:36', asr: '15:59', maghrib: '18:29', isha: '19:39', stale: false });
  });

  it('falls back to the last cached times when the API is down', async () => {
    await fetchPrayerTimes(LAGOS, '2026-12-03', ok({ Fajr: '05:29', Dhuhr: '12:36', Asr: '15:59', Maghrib: '18:29', Isha: '19:39' }) as unknown as typeof fetch);
    const down = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const times = await fetchPrayerTimes(LAGOS, '2026-12-04', down as unknown as typeof fetch);
    expect(times).toMatchObject({ fajr: '05:29', isha: '19:39', stale: true });
    await expect(fetchPrayerTimes({ city: 'London', country: 'UK', method: 3 }, '2026-12-04', down as unknown as typeof fetch)).rejects.toThrow();
  });

  it('puts a city\'s times on the member\'s own clock (audit, 6 Dec: London city, Lagos day)', () => {
    const london = { day: '2026-12-06', stale: false, tz: 'Europe/London', fajr: '06:15', dhuhr: '11:58', asr: '13:35', maghrib: '15:53', isha: '17:40' };
    expect(inZone(london, 'Africa/Lagos')).toMatchObject({ fajr: '07:15', dhuhr: '12:58', isha: '18:40', tz: 'Africa/Lagos' });
    expect(inZone(london, 'Europe/London')).toBe(london);
    const { tz: _tz, ...noZone } = london;
    void _tz;
    expect(inZone(noZone, 'Africa/Lagos')).toEqual(noZone);
  });

  it('reads today\'s cached times first: Aladhan once a day per place (audit, 6 Dec)', async () => {
    const first = ok({ Fajr: '05:29', Dhuhr: '12:36', Asr: '15:59', Maghrib: '18:29', Isha: '19:39' });
    await fetchPrayerTimes(LAGOS, '2026-12-03', first as unknown as typeof fetch);
    const again = vi.fn();
    expect(await fetchPrayerTimes(LAGOS, '2026-12-03', again as unknown as typeof fetch)).toMatchObject({ fajr: '05:29', stale: false });
    expect(again).not.toHaveBeenCalled();
    const tomorrow = ok({ Fajr: '05:30', Dhuhr: '12:36', Asr: '15:59', Maghrib: '18:30', Isha: '19:40' });
    expect(await fetchPrayerTimes(LAGOS, '2026-12-04', tomorrow as unknown as typeof fetch)).toMatchObject({ fajr: '05:30' });
    expect(tomorrow).toHaveBeenCalledOnce();
  });

  it('PRAYER-STILL: keeps the last times for the same place only, from any day, to put Today in order', async () => {
    expect(lastKnownTimes(LAGOS)).toBeNull();   // a new phone: none
    await fetchPrayerTimes(LAGOS, '2026-12-03', ok({ Fajr: '05:29', Dhuhr: '12:36', Asr: '15:59', Maghrib: '18:29', Isha: '19:39' }) as unknown as typeof fetch);
    expect(lastKnownTimes(LAGOS)).toMatchObject({ day: '2026-12-03', fajr: '05:29', isha: '19:39', stale: true });
    expect(lastKnownTimes({ ...LAGOS, city: ' lagos ' })).not.toBeNull();   // the same place, however it's typed
    expect(lastKnownTimes({ ...LAGOS, method: 2 })).toBeNull();            // another method is another place's times
    expect(lastKnownTimes({ city: 'Abuja', country: 'Nigeria', method: 3 })).toBeNull();
    expect(lastKnownTimes({ ...LAGOS, lat: 6.52, lng: 3.38 })).toBeNull();  // a position isn't the city
    expect(lastKnownTimes(null)).toBeNull();
    expect(prayerPlaceKey(null)).toBeNull();
    expect(prayerPlaceKey({ ...LAGOS, lat: 6.5244, lng: 3.3792 })).toBe('@6.52,3.38|3');
  });

  // PLACE-NOT-FOUND (Reviewer #830 16:12): only an answer that says the place isn't known is "not found".
  it.each([
    ['a 400 (a city it can\'t find)', () => Response.json({ code: 400, status: 'BAD_REQUEST', data: 'Unable to find the city.' }, { status: 400 }), true],
    ['a 404', () => new Response('nope', { status: 404 }), true],
    ['an answer with no timings', () => Response.json({ code: 200, data: {} }), true],
    ['a 401 (the service refusing us)', () => new Response('', { status: 401 }), false],
    ['a 403', () => new Response('', { status: 403 }), false],
    ['a 422', () => new Response('', { status: 422 }), false],
    ['a 408 (slow)', () => new Response('', { status: 408 }), false],
    ['a 429 (too many)', () => new Response('', { status: 429 }), false],
    ['a 503 (down)', () => new Response('', { status: 503 }), false],
    ['offline', () => { throw new TypeError('Failed to fetch'); }, false],
  ])('PLACE-NOT-FOUND: %s → not found is %s', async (_, answer, lost) => {
    const fetcher = async () => answer();
    const error = await fetchPrayerTimes({ city: 'Lagoss', country: 'Nigeria', method: 3 }, '2026-12-29', fetcher as unknown as typeof fetch).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(placeNotFound(error)).toBe(lost);
  });

  it('turns a time into hours', () => {
    expect(toHours('05:30')).toBe(5.5);
    expect(toHours('19:39')).toBeCloseTo(19.65);
  });
});

describe("Jumu'ah on Fridays (D-19)", () => {
  it("calls Dhuhr Jumu'ah on a Friday only", () => {
    expect(isFriday('2027-03-12')).toBe(true);
    expect(isFriday('2027-03-10')).toBe(false);
    expect(prayersFor('2027-03-12').find((p) => p.key === 'dhuhr')?.label).toBe("Jumu'ah");
    expect(prayersFor('2027-03-10').find((p) => p.key === 'dhuhr')?.label).toBe('Dhuhr');
    expect(prayersFor(null).map((p) => p.label)).toEqual(['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']);
  });
});
