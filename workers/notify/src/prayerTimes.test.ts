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

  // ALADHAN-DOWN (Reviewer, #830 28 Dec 06:50): down, slow or nonsense is never saved and never sent; it's tried again later
  // (save_prayer_days backs off up to 6 hours), and alerts use the last good times of the 3 days before.
  it('refuses times out of order, but takes an Isha after midnight', () => {
    const timings = ANSWER.data.timings;
    const answer = (over: Record<string, string>) => ({ data: { timings: { ...timings, ...over }, meta: { timezone: 'Africa/Lagos' } } });
    expect(parseTimes(answer({ Isha: '12:00' }))).toBeNull();
    expect(parseTimes(answer({ Fajr: '13:00' }))).toBeNull();
    expect(parseTimes(answer({ Asr: '12:00' }))).toBeNull();
    expect(parseTimes(answer({ Fajr: '03:01', Isha: '00:20' }))?.isha).toBe('00:20');
  });

  it('Aladhan down, slow or answering nonsense: nothing saved, each place reported to try again, and the run never throws', async () => {
    for (const aladhan of [
      async () => { throw new TypeError('network down'); },
      async () => { throw new DOMException('The operation timed out.', 'TimeoutError'); },   // AbortSignal.timeout(5000)
      async () => new Response('<html>Service Unavailable</html>', { status: 503 }),
      async () => new Response('<html>not json</html>', { status: 200 }),
      async () => new Response(JSON.stringify({ data: { timings: { Fajr: '25:99' }, meta: { timezone: 'Africa/Lagos' } } })),
      async () => new Response(JSON.stringify({ data: { timings: { ...ANSWER.data.timings, Isha: '09:00' }, meta: { timezone: 'Africa/Lagos' } } })),
    ]) {
      const saved: unknown[] = [];
      const fetcher = vi.fn(async (url: string, init?: { body?: string }) => {
        if (url.endsWith('/rpc/prayer_days_wanted')) return new Response(JSON.stringify([LAGOS]));
        if (url.endsWith('/rpc/save_prayer_days')) { saved.push(JSON.parse(init?.body ?? '{}')); return new Response('0'); }
        return aladhan();
      });
      expect(await fetchWantedTimes(ENV, fetcher as unknown as typeof fetch)).toEqual({ wanted: 1, saved: 0, failed: 1, requests: 3 });
      expect(saved).toEqual([{ p_rows: [{ place_key: 'lagos|nigeria|3', day: '2027-03-11', failed: true }] }]);
    }
  });

  it('asks Aladhan with a 5-second limit, so a slow answer is a failed one', async () => {
    const signals: (AbortSignal | undefined)[] = [];
    const fetcher = vi.fn(async (url: string, init?: { signal?: AbortSignal; body?: string }) => {
      if (url.endsWith('/rpc/prayer_days_wanted')) return new Response(JSON.stringify([LAGOS]));
      if (url.endsWith('/rpc/save_prayer_days')) return new Response('1');
      signals.push(init?.signal);
      return new Response(JSON.stringify(ANSWER));
    });
    await fetchWantedTimes(ENV, fetcher as unknown as typeof fetch);
    expect(signals).toHaveLength(1);
    expect(signals[0]).toBeInstanceOf(AbortSignal);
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

  it('a late salah alert gets only what is left of its 20 minutes', async () => {
    const device = { endpoint: 'https://push.example.test/1', p256dh: 'k', auth: 'a' };
    const alert = (id: string, seconds_left: number | null) => ({ id, user_id: id, title: 'Asr', body: 'x', url: '/today', urgent: false, devices: [device], kind: 'salah', seconds_left });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(url.endsWith('/rpc/claim_notification_batch')
      ? JSON.stringify([alert('on-time', 1200), alert('late', 90), alert('at-the-end', 0), alert('not-said', null)]) : '')));
    const push = vi.fn(async () => 201);
    await run({ ...ENV, SEND_ENABLED: 'true', VAPID_PUBLIC_KEY: 'p', VAPID_PRIVATE_KEY: 'q' }, push as never, 50);
    expect((push.mock.calls as unknown as unknown[][]).map((c) => c[5])).toEqual([1200, 90, 0, 1200]);
  });
});
