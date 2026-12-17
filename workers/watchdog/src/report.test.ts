// @vitest-environment node
// AUD-05: what the watchdog sends to Sentry, through the handler as deployed. In its own file because Sentry keeps
// one client for the life of the Worker.
import { expect, it, vi } from 'vitest';
import entry from './entry';

it('a late job reaches Sentry as one error, grouped by the day and the problem, with nothing personal', async () => {
  const sent: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: { body: string | Uint8Array }) => {
    if (input.endsWith('/rpc/read_job_health')) return Response.json([{ job: 'wmt-close-due-days', state: 'late' }]);
    if (input.includes('ingest.de.sentry.io')) sent.push(typeof init.body === 'string' ? init.body : new TextDecoder().decode(init.body));
    return new Response(null, { status: 204 });
  }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const scheduled = entry.scheduled as unknown as (event: object, env: object, ctx: object) => Promise<void>;
  await expect(scheduled({ scheduledTime: Date.parse('2026-12-18T10:05:00Z'), cron: '*/5 * * * *' }, {
    SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'sb_secret_example',
    SENTRY_DSN: 'https://key@o1.ingest.de.sentry.io/2', SENTRY_ENVIRONMENT: 'staging',
  }, { waitUntil: vi.fn(), passThroughOnException: vi.fn() })).rejects.toThrow('WMT watchdog: wmt-close-due-days is late');

  await vi.waitFor(() => expect(sent).toHaveLength(1));
  const event = sent[0]!.split('\n').filter((line) => line.includes('"exception"')).map((line) => JSON.parse(line) as Record<string, unknown>);
  expect(event).toHaveLength(1);
  expect(event[0]).toMatchObject({ environment: 'staging', fingerprint: ['watchdog', '2026-12-18', 'wmt-close-due-days is late'] });
  expect(sent[0]).not.toContain('sb_secret_example');
});
