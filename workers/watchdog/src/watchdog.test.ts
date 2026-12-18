// @vitest-environment node
// AUD-05: the watchdog throws when a scheduled job is late, missing or failing, or when the database doesn't answer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import entry from './entry';
import { WatchdogError, ignored, problems } from './index';

const env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'sb_secret_example' };
const AT = Date.parse('2026-12-18T10:05:00Z');

let health: Array<() => Response | Promise<Response>>;
const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
const rows = (...list: Array<[string, string]>) => () => Response.json(list.map(([job, state]) => ({ job, state })));

beforeEach(() => {
  calls.length = 0;
  health = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (input: string | Request | URL, init?: { body?: string | Uint8Array }) => {
    const url = String(input instanceof Request ? input.url : input);
    const body = typeof init?.body === 'string' ? init.body : new TextDecoder().decode(init?.body);
    calls.push({ url, body: JSON.parse(body) as Record<string, unknown> });
    if (url.endsWith('/rpc/read_job_health')) return (health.length > 1 ? health.shift()! : health[0]!)();
    return new Response(null, { status: 204 });
  }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// Through the handler as deployed: Sentry wraps it, and is off without SENTRY_DSN.
const scheduled = entry.scheduled as unknown as (event: object, env: object, ctx: object) => Promise<void>;
const run = (more: object = {}) => scheduled({ scheduledTime: AT, cron: '*/5 * * * *' }, { ...env, ...more }, { waitUntil: vi.fn(), passThroughOnException: vi.fn() });

describe('AUD-05: the watchdog', () => {
  it('is quiet when every job is on time, and leaves its own receipt first', async () => {
    health = [rows()];
    await expect(run()).resolves.toBeUndefined();
    expect(calls.map((c) => c.url.split('/rpc/')[1])).toEqual(['record_job_run', 'read_job_health']);
    expect(calls[0]!.body).toMatchObject({ p_job: 'watchdog', p_ok: true });
  });

  it('throws with the job and its state, and nothing else', async () => {
    health = [rows(['wmt-queue-notifications', 'failing'], ['wmt-close-due-days', 'late'])];
    await expect(run()).rejects.toThrow('WMT watchdog: wmt-close-due-days is late; wmt-queue-notifications is failing');
  });

  it('leaves out the jobs that don\'t run here', async () => {
    health = [rows(['notify_sender', 'missing'], ['payments_renewals', 'missing'])];
    await expect(run({ IGNORE_JOBS: 'notify_sender,payments_*' })).resolves.toBeUndefined();
    await expect(run({ IGNORE_JOBS: 'payments_*' })).rejects.toThrow('notify_sender is missing');
    expect(ignored('')('notify_sender')).toBe(false);
  });

  it('tries once more when the database doesn\'t answer, then says so', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    health = [() => new Response('down', { status: 503 }), rows()];
    const blip = expect(run()).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(5_000);
    await blip;
    health = [() => new Response('down', { status: 503 })];
    const outage = expect(run()).rejects.toThrow('WMT watchdog: the database did not answer');
    await vi.advanceTimersByTimeAsync(5_000);
    await outage;
    vi.useRealTimers();
    health = [() => Promise.reject(new TypeError('network'))];
    expect(await problems(env, 0)).toEqual(['the database did not answer']);
    health = [() => Response.json({ message: 'not a list' })];
    expect(await problems(env, 0)).toEqual(['the database did not answer']);
  });

  it('one email a day for the same problem, and a new one when it changes', () => {
    const day = (at: string, ...found: string[]) => new WatchdogError(found, Date.parse(at)).fingerprint.join('|');
    expect(day('2026-12-18T10:05:00Z', 'a is late')).toBe(day('2026-12-18T22:55:00Z', 'a is late'));
    expect(day('2026-12-18T10:05:00Z', 'a is late')).not.toBe(day('2026-12-19T10:05:00Z', 'a is late'));
    expect(day('2026-12-18T10:05:00Z', 'a is late')).not.toBe(day('2026-12-18T10:10:00Z', 'a is failing'));
  });
});

describe('AUD2-02 independent alarm', () => {
  const poll = (IGNORE_JOBS = '', path = '/', method = 'GET') =>
    (entry.fetch as unknown as (req: Request, env: object, ctx: object) => Promise<Response>)(
      new Request('https://watchdog.example.test' + path, { method }), { ...env, IGNORE_JOBS },
      { waitUntil: vi.fn(), passThroughOnException: vi.fn() },
    );

  it('reports fresh health without ever recording a heartbeat', async () => {
    health = [rows(['payments_renewals', 'missing']), rows(['watchdog', 'late'])];
    const good = await poll('payments_*');
    expect(good.status).toBe(200);
    expect(good.headers.get('cache-control')).toContain('no-store');
    expect(await good.text()).toBe('[{"job":"watchdog","state":"ok"}]');
    const bad = await poll('*');
    expect(bad.status).toBe(500);
    expect(await bad.json()).toEqual([{ job: 'watchdog', state: 'late' }]);
    expect(calls.map(c => c.url.split('/rpc/')[1])).toEqual(['read_job_health', 'read_job_health']);
  });

  it('returns only affected job names and states', async () => {
    health = [() => Response.json([{ job: 'wmt-close-due-days', state: 'late', detail: 'private' },
      { job: 'notify_sender', state: 'failing' }])];
    const result = await poll();
    expect(result.status).toBe(500);
    expect(await result.json()).toEqual([{ job: 'wmt-close-due-days', state: 'late' },
      { job: 'notify_sender', state: 'failing' }]);
  });

  it('fails closed on an unreadable result without returning diagnostics', async () => {
    for (const reply of [() => new Response('private', { status: 503 }), () => Response.json([null]),
      rows(['private detail', 'missing']), rows(['notify_sender', 'private']), () => Promise.reject(new Error('private'))]) {
      health = [reply];
      const result = await poll();
      expect(result.status).toBe(500);
      expect(await result.json()).toEqual([{ job: 'watchdog', state: 'unknown' }]);
    }
  });

  it('does not query the database for other routes or writes', async () => {
    expect((await poll('', '/other')).status).toBe(404);
    expect((await poll('', '/', 'POST')).status).toBe(405);
    expect(calls).toHaveLength(0);
  });
});
