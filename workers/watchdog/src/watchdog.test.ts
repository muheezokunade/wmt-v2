// @vitest-environment node
// AUD-05: the watchdog throws when a scheduled job is late, missing or failing, or when the database doesn't answer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import entry from './entry';
import { CODES_PROBLEM, CODES_WARN, WatchdogError, ignored, missingFrom, problems } from './index';

const env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'sb_secret_example' };
const AT = Date.parse('2026-12-18T10:05:00Z');

let health: Array<() => Response | Promise<Response>>;
let codes: () => Response;
const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
const rows = (...list: Array<[string, string]>) => () => Response.json(list.map(([job, state]) => ({ job, state })));

beforeEach(() => {
  calls.length = 0;
  health = [];
  codes = () => Response.json(0);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (input: string | Request | URL, init?: { body?: string | Uint8Array }) => {
    const url = String(input instanceof Request ? input.url : input);
    const body = typeof init?.body === 'string' ? init.body : new TextDecoder().decode(init?.body);
    calls.push({ url, body: JSON.parse(body) as Record<string, unknown> });
    if (url.endsWith('/rpc/read_job_health')) return (health.length > 1 ? health.shift()! : health[0]!)();
    if (url.endsWith('/rpc/sign_in_codes_sent')) return codes();
    return new Response(null, { status: 204 });
  }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// Through the handler as deployed: Sentry wraps it, and is off without SENTRY_DSN.
const scheduled = entry.scheduled as unknown as (event: object, env: object, ctx: object) => Promise<void>;
const run = (more: object = {}) => scheduled({ scheduledTime: AT, cron: '*/5 * * * *' }, { ...env, ...more }, { waitUntil: vi.fn(), passThroughOnException: vi.fn() });

describe('EMAIL-LIMIT: the sign-in emails', () => {
  it('says so once enough people were sent a code, in words that stay the same all day', async () => {
    health = [rows()];
    codes = () => Response.json(CODES_WARN - 1);
    await expect(run()).resolves.toBeUndefined();
    for (const n of [CODES_WARN, CODES_WARN + 20]) {
      codes = () => Response.json(n);
      await expect(run()).rejects.toMatchObject({ message: `WMT watchdog: ${CODES_PROBLEM}`, fingerprint: ['watchdog', '2026-12-18', CODES_PROBLEM] });
    }
  });
  it('never hides a job\'s problem, and is quiet when the count can\'t be read', async () => {
    health = [rows(['wmt-close-due-days', 'late'])];
    codes = () => new Response('no such function', { status: 404 });
    await expect(run()).rejects.toThrow(/^WMT watchdog: wmt-close-due-days is late$/);
    codes = () => Response.json(CODES_WARN + 9);
    await expect(run()).rejects.toThrow(`wmt-close-due-days is late; ${CODES_PROBLEM}`);
  });
  it('EMAIL-LIMIT: the alert says what to do: newcomers use Continue with Google, which needs no email', () => {
    expect(CODES_PROBLEM).toContain('ask newcomers to tap Continue with Google, which needs no email');
  });
});

describe('AUD-05: the watchdog', () => {
  it('is quiet when every job is on time, and leaves its own receipt first', async () => {
    health = [rows()];
    await expect(run()).resolves.toBeUndefined();
    expect(calls.map((c) => c.url.split('/rpc/')[1])).toEqual(['record_job_run', 'read_job_health', 'sign_in_codes_sent']);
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

// SENTRY-1 (#27, 19 Dec): payments went live at 03:30 Lagos (02:30 UTC) and the watchdog, deployed after it, reported
// "payments_reconcile is missing" for about 20 hours: the reconcile runs daily at 00:32 UTC.
describe('SENTRY-1: a job that has never run is missing only after its first slot since the watchdog was deployed', () => {
  const DEPLOYED_AT = '2026-12-19T02:35:00Z';
  const at = (iso: string) => scheduled({ scheduledTime: Date.parse(iso), cron: '*/5 * * * *' }, { ...env, DEPLOYED_AT }, { waitUntil: vi.fn(), passThroughOnException: vi.fn() });

  it('never run, deployed 5 minutes ago: not missing yet', async () => {
    health = [rows(['payments_renewals', 'missing'], ['payments_reconcile', 'missing'])];
    await expect(at('2026-12-19T02:40:00Z')).resolves.toBeUndefined();
  });

  it('never run, past its first slot and grace: missing', async () => {
    health = [rows(['payments_renewals', 'missing'])];
    await expect(at('2026-12-19T02:55:00Z')).rejects.toThrow('WMT watchdog: payments_renewals is missing');
  });

  it('a daily job: quiet until the next 00:32 UTC and its hour of grace, then missing', async () => {
    health = [rows(['payments_reconcile', 'missing'])];
    await expect(at('2026-12-19T22:55:00Z')).resolves.toBeUndefined();
    await expect(at('2026-12-20T01:30:00Z')).resolves.toBeUndefined();
    await expect(at('2026-12-20T01:35:00Z')).rejects.toThrow('WMT watchdog: payments_reconcile is missing');
    expect(new Date(missingFrom('payments_reconcile', Date.parse(DEPLOYED_AT))).toISOString()).toBe('2026-12-20T01:32:00.000Z');
    // Deployed just before 00:32: that same night's slot counts.
    expect(new Date(missingFrom('payments_reconcile', Date.parse('2026-12-19T00:10:00Z'))).toISOString()).toBe('2026-12-19T01:32:00.000Z');
    // Twice a week (Mon and Thu 07:00 UTC): from a Saturday, the next Monday.
    expect(new Date(missingFrom('wmt-family-prompts', Date.parse(DEPLOYED_AT))).toISOString()).toBe('2026-12-21T08:00:00.000Z');
  });

  it('late and failing are never held back, even right after a deploy', async () => {
    health = [rows(['payments_reconcile', 'late'], ['payments_renewals', 'failing'])];
    await expect(at('2026-12-19T02:40:00Z')).rejects.toThrow('WMT watchdog: payments_reconcile is late; payments_renewals is failing');
  });

  it('without a deploy time (or a bad or future one), missing is reported as the database says', async () => {
    health = [rows(['payments_reconcile', 'missing'])];
    await expect(run()).rejects.toThrow('payments_reconcile is missing');
    for (const bad of ['', 'not a date', '2099-01-01T00:00:00Z']) {
      await expect(scheduled({ scheduledTime: AT, cron: '*/5 * * * *' }, { ...env, DEPLOYED_AT: bad }, { waitUntil: vi.fn(), passThroughOnException: vi.fn() }))
        .rejects.toThrow('payments_reconcile is missing');
    }
  });

  it('the page UptimeRobot reads stays 200 meanwhile', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-19T03:00:00Z'));
    health = [rows(['payments_reconcile', 'missing'])];
    const page = await (entry.fetch as unknown as (req: Request, env: object, ctx: object) => Promise<Response>)(
      new Request('https://watchdog.example.test/'), { ...env, DEPLOYED_AT }, { waitUntil: vi.fn(), passThroughOnException: vi.fn() });
    expect(page.status).toBe(200);
    expect(await page.json()).toEqual([{ job: 'watchdog', state: 'ok' }]);
  });
});
