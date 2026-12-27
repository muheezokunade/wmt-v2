// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { sentryOptions } from './sentry';
import coachEntry from '../coach/src/entry';
import coach from '../coach/src/index';
import notifyEntry from '../notify/src/entry';
import notify from '../notify/src/index';
import paymentsEntry from '../payments/src/entry';
import payments from '../payments/src/index';
import registrationEntry from '../registration/src/entry';
import registration from '../registration/src/index';
import quranEntry from '../quran/src/entry';
import quran from '../quran/src/index';

describe('Sentry for every Worker (F-08)', () => {
  it('is off without a DSN', () => {
    expect(sentryOptions({})).toBeUndefined();
  });

  it('tags the environment and keeps nothing personal', () => {
    const options = sentryOptions({ SENTRY_DSN: 'https://key@o1.ingest.de.sentry.io/2', SENTRY_ENVIRONMENT: 'staging' });
    expect(options).toMatchObject({ dsn: 'https://key@o1.ingest.de.sentry.io/2', environment: 'staging', tracesSampleRate: 0 });
    const event = options!.beforeSend!({
      request: { url: 'https://w.example.test/v1/test?space=abc#x', headers: { authorization: 'Bearer member-token' },
                 cookies: { a: 'b' }, data: '{"email":"m@example.test"}', query_string: 'space=abc' },
      user: { id: 'u1', email: 'm@example.test' },
    } as never, {} as never) as { request: Record<string, unknown>; user?: unknown };
    expect(event.request).toEqual({ url: 'https://w.example.test/v1/test' });
    expect(event.user).toBeUndefined();
  });

  it('AUD2-11: never samples or filters Worker errors, so job and watchdog alerts always reach Sentry', () => {
    const options = sentryOptions({ SENTRY_DSN: 'https://key@o1.ingest.de.sentry.io/2', SENTRY_ENVIRONMENT: 'production' })!;
    expect(options.sampleRate).toBe(1);
    const alert = { exception: { values: [{ type: 'WatchdogError', value: 'WMT watchdog: wmt-close-due-days is late' }] } };
    expect(options.beforeSend!(alert as never, {} as never)).toBe(alert);
    const offline = { exception: { values: [{ type: 'TypeError', value: 'Failed to fetch' }] } };
    expect(options.beforeSend!(offline as never, {} as never)).toBe(offline);
  });

  it('wraps each Worker without changing which handlers it has', () => {
    for (const [entry, original] of [[notifyEntry, notify], [paymentsEntry, payments], [registrationEntry, registration], [quranEntry, quran], [coachEntry, coach]] as const) {
      expect(typeof entry.fetch).toBe('function');
      expect('scheduled' in entry).toBe('scheduled' in original);
    }
  });

  it('passes requests through unchanged when Sentry is off', async () => {
    const reply = await notifyEntry.fetch!(new Request('https://notify.example.test/'), { SUPABASE_URL: 'x', SUPABASE_SERVICE_KEY: 'y' } as never, { waitUntil() {}, passThroughOnException() {} } as never);
    expect(await reply.json()).toEqual({ ok: true });
  });

  it('throws one labelled test error at /v1/debug/sentry on staging only', async () => {
    const ctx = { waitUntil() {}, passThroughOnException() {} } as never;
    const env = { SUPABASE_URL: 'x', SUPABASE_SERVICE_KEY: 'y' };
    await expect(async () => notifyEntry.fetch!(new Request('https://n.example.test/v1/debug/sentry'), { ...env, SENTRY_TEST_ROUTE: 'true' } as never, ctx))
      .rejects.toThrow(/WMT notify Worker test error/);
    const prod = await notifyEntry.fetch!(new Request('https://n.example.test/v1/debug/sentry'), env as never, ctx);
    expect(prod.status).toBe(200);
  });
});

