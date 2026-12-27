import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchWantedTimes, parseTimes, wantedUrl, type Wanted } from './prayerTimes';
import { prayerTimesUrl } from '../../../src/lib/prayerUrl';
import { run } from './sender';

// SALAH-ALERTS: made-up places only. Nothing reaches Aladhan or Supabase: fetch is a stand-in.
const ENV = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'sb_secret_test' };
const LAGOS: Wanted = { place_key: 'lagos|nigeria|3', day: '2027-03-11', lat: null, lng: null, city: 'Lagos', country: 'Nigeria', method: 3 };
const NEAR: Wanted = { place_key: '@6.45,3.39|3', day: '2027-03-11', lat: '6.45', lng: '3.39', city: null, country: null, method: 3 };
const ANSWER = { data: { timings: { Fajr: '05:45 (WAT)', Sunrise: '06:58', Dhuhr: '12:58', Asr: '16:10', Maghrib: '18:50', Isha: '20:00' }, meta: { timezone: 'Africa/Lagos' } } };

afterEach(() => vi.unstubAllGlobals());

describe('salah alert times (SALAH-ALERTS)', () => {
  it('asks Aladhan exactly what Today asks, by city or by rounded position', () => {
    expect(wantedUrl(LAGOS)).toBe(prayerTimesUrl({ city: 'Lagos', country: 'Nigeria', method: 3 }, '2027-03-11'));
    expect(wantedUrl(NEAR)).toBe('https://api.aladhan.com/v1/timings/11-03-2027?latitude=6.45&longitude=3.39&method=3');
    expect(wantedUrl({ ...LAGOS, city: null })).toBeNull();
    expect(wantedUrl({ ...LAGOS, day: 'tomorrow' })).toBeNull();
  });

  it('keeps the five times on the place\'s clock, and refuses an answer that isn\'t times', () => {
    expect(parseTimes(ANSWER)).toEqual({ tz: 'Africa/Lagos', fajr: '05:45', dhuhr: '12:58', asr: '16:10', maghrib: '18:50', isha: '20:00' });
    expect(parseTimes({ data: { timings: { ...ANSWER.data.timings, Isha: '' }, meta: { timezone: 'Africa/Lagos' } } })).toBeNull();
    expect(parseTimes({ data: { timings: ANSWER.data.timings } })).toBeNull();
    expect(parseTimes(null)).toBeNull();
  });

  it('saves what Aladhan answered and reports the rest to try again, within its requests', async () => {
    const saved: unknown[] = [];
    const fetcher = vi.fn(async (url: string, init?: { body?: string }) => {
      if (url.endsWith('/rpc/prayer_days_wanted')) return new Response(JSON.stringify([LAGOS, NEAR]));
      if (url.endsWith('/rpc/save_prayer_days')) { saved.push(JSON.parse(init?.body ?? '{}')); return new Response('2'); }
      if (url.includes('timingsByCity')) return new Response(JSON.stringify(ANSWER));
      return new Response('down', { status: 503 });
    });
    const result = await fetchWantedTimes(ENV, fetcher as unknown as typeof fetch, 2);
    expect(result).toEqual({ wanted: 2, saved: 1, failed: 1, requests: 4 });
    expect(saved).toEqual([{ p_rows: [
      { place_key: 'lagos|nigeria|3', day: '2027-03-11', tz: 'Africa/Lagos', fajr: '05:45', dhuhr: '12:58', asr: '16:10', maghrib: '18:50', isha: '20:00' },
      { place_key: '@6.45,3.39|3', day: '2027-03-11', failed: true },
    ] }]);
  });

  it('with nothing wanted, makes one call', async () => {
    const fetcher = vi.fn(async () => new Response('[]'));
    expect(await fetchWantedTimes(ENV, fetcher as unknown as typeof fetch)).toEqual({ wanted: 0, saved: 0, failed: 0, requests: 1 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('sends a salah alert with a 20-minute life and the turn-off action, and others as before', async () => {
    const device = { endpoint: 'https://push.example.test/1', p256dh: 'k', auth: 'a' };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(url.endsWith('/rpc/claim_notification_batch')
      ? JSON.stringify([
        { id: 's1', user_id: 'u1', title: 'Dhuhr · 12:58pm', body: 'It’s time to pray. Tick it when you’ve prayed.', url: '/today', urgent: false, devices: [device], kind: 'salah' },
        { id: 'n1', user_id: 'u1', title: 'Your day is ready', body: 'x', url: '/today', urgent: false, devices: [device], kind: 'morning' },
      ])
      : '')));
    const push = vi.fn(async () => 201);
    await run({ ...ENV, SEND_ENABLED: 'true', VAPID_PUBLIC_KEY: 'p', VAPID_PRIVATE_KEY: 'q' }, push as never, 50);
    const calls = push.mock.calls as unknown as unknown[][];
    expect(calls[0]!.slice(3)).toEqual([true, undefined, 1200]);
    expect(JSON.parse(calls[0]![1] as string)).toMatchObject({ kind: 'salah', title: 'Dhuhr · 12:58pm' });
    expect(calls[1]!.slice(3)).toEqual([false]);
    expect(JSON.parse(calls[1]![1] as string).kind).toBeUndefined();
  });
});
