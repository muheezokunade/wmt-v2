import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPrayerTimes, inZone, isFriday, prayersFor, toHours } from './prayer';

beforeEach(() => window.localStorage.clear());

const LAGOS = { city: 'Lagos', country: 'Nigeria', method: 3 };
const ok = (timings: Record<string, string>) =>
  vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 200, data: { timings } }), { status: 200 }));

describe('prayer times (G-17)', () => {
  it('asks Aladhan for the city, date and method, and reads the five prayers and sunrise (ARC-NOW)', async () => {
    const fetcher = ok({ Fajr: '05:29', Sunrise: '06:43', Dhuhr: '12:36', Asr: '15:59', Maghrib: '18:29', Isha: '19:39 (WAT)' });
    const times = await fetchPrayerTimes(LAGOS, '2026-12-03', fetcher as unknown as typeof fetch);
    expect(fetcher).toHaveBeenCalledWith('https://api.aladhan.com/v1/timingsByCity/03-12-2026?city=Lagos&country=Nigeria&method=3');
    expect(times).toEqual({ day: '2026-12-03', fajr: '05:29', sunrise: '06:43', dhuhr: '12:36', asr: '15:59', maghrib: '18:29', isha: '19:39', stale: false });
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
    // ARC-NOW: sunrise moves with the five, and a saved day without it stays without it.
    expect(inZone({ ...london, sunrise: '07:58' }, 'Africa/Lagos').sunrise).toBe('08:58');
    expect(inZone(london, 'Africa/Lagos')).not.toHaveProperty('sunrise');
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
