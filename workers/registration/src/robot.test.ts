// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import * as Sentry from '@sentry/cloudflare';

vi.mock('@sentry/cloudflare', () => ({ captureMessage: vi.fn() }));
import { handleRegistration, type Env } from './index';
import { handleEvents } from './events';
import { SITEVERIFY } from './robot';

// Made-up values only. The secret is built from parts so no scanner reads it as a key.
const SECRET = ['made', 'up', 'turnstile', 'secret'].join('-');
const TOKEN = 'made-up-turnstile-token-0123456789';
const site = 'https://wemovetomorrow.example.test';
const season = { season: '2027', name: 'Example', email: 'example@example.test', phone: '+2348012345678', focus: ['Study'] };
const event = { event: 'goal-setting-night-2027', firstName: 'Aisha', email: 'aisha@example.test', phone: '+2348012345678', reminder: true, contact: false };

type Verdict = { success: boolean; hostname?: string; action?: string; 'error-codes'?: string[]; status?: number } | 'down' | 'http500';

function fixture(over: Partial<Env> = {}, verdict: Verdict = { success: true, hostname: 'wemovetomorrow.example.test', action: 'join' }, allowed = true) {
  const limit = vi.fn(async () => ({ success: allowed }));
  const verified: FormData[] = [];
  const send = vi.fn<typeof fetch>(async (input, init) => {
    if (String(input) === SITEVERIFY) {
      verified.push(init?.body as FormData);
      if (verdict === 'down') throw new TypeError('fetch failed');
      if (verdict === 'http500') return new Response('oops', { status: 500 });
      return Response.json(verdict, { status: verdict.status ?? 200 });
    }
    if (String(input).endsWith('/register_event')) return Response.json({ title: 'Night', starts_at: null, ends_at: null, meet_link: null, whatsapp_link: null, token: 't' });
    return new Response(null, { status: 204 });
  });
  const env: Env = {
    SUPABASE_URL: 'https://database.example.test',
    SUPABASE_SERVICE_KEY: 'test-fixture',
    ALLOWED_ORIGINS: site,
    REGISTRATION_LIMIT: { limit },
    TURNSTILE_JOIN: 'on',
    TURNSTILE_SECRET: SECRET,
    ...over,
  };
  const database = () => send.mock.calls.filter(([input]) => String(input).startsWith('https://database.example.test'));
  return { env, send, verified, database, limit };
}

const join = (payload: unknown) => new Request('https://registration.example.test/v1/register', {
  method: 'POST', headers: { Origin: site, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9' }, body: JSON.stringify(payload),
});
const signUp = (payload: unknown) => new Request('https://registration.example.test/v1/events/register', {
  method: 'POST', headers: { Origin: site, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9' }, body: JSON.stringify(payload),
});

describe('TURNSTILE-JOIN: switched off', () => {
  it('with the switch off, or no secret, nothing is asked of Cloudflare and sign-ups work as before', async () => {
    for (const over of [{ TURNSTILE_JOIN: undefined }, { TURNSTILE_JOIN: 'off' }, { TURNSTILE_SECRET: undefined }] as Partial<Env>[]) {
      const f = fixture(over);
      expect((await handleRegistration(join(season), f.env, f.send)).status).toBe(204);
      expect((await handleEvents(signUp(event), f.env, f.send)).status).toBe(200);
      expect(f.verified).toHaveLength(0);
    }
  });
});

describe('TURNSTILE-JOIN: switched on', () => {
  it('a passed check on our own site, for this form: saved, and the token never reaches the database', async () => {
    const f = fixture();
    expect((await handleRegistration(join({ ...season, turnstile: TOKEN }), f.env, f.send)).status).toBe(204);
    const form = f.verified[0]!;
    expect(form.get('secret')).toBe(SECRET);
    expect(form.get('response')).toBe(TOKEN);
    expect(form.get('remoteip')).toBe('203.0.113.9');
    expect(f.database()).toHaveLength(1);
    expect(String(f.database()[0]![1]?.body)).not.toContain(TOKEN);
    expect(String(f.database()[0]![1]?.body)).not.toContain('turnstile');
  });

  it('the event form checks for its own action', async () => {
    const f = fixture({}, { success: true, hostname: 'wemovetomorrow.example.test', action: 'event' });
    expect((await handleEvents(signUp({ ...event, turnstile: TOKEN }), f.env, f.send)).status).toBe(200);
    expect(String(f.database()[0]![1]?.body)).not.toContain(TOKEN);
  });

  it('refuses with robot_check, and writes nothing, when the token is missing, refused, from another site or for another form', async () => {
    const cases: [unknown, Verdict][] = [
      [undefined, { success: true, hostname: 'wemovetomorrow.example.test', action: 'join' }],
      [42, { success: true, hostname: 'wemovetomorrow.example.test', action: 'join' }],
      [TOKEN, { success: false, 'error-codes': ['invalid-input-response'] }],
      [TOKEN, { success: true, hostname: 'someone-else.example', action: 'join' }],
      [TOKEN, { success: true, hostname: 'wemovetomorrow.example.test', action: 'sign-in-code' }],
      [TOKEN, { success: true, hostname: 'wemovetomorrow.example.test', action: 'event' }],
    ];
    for (const [turnstile, verdict] of cases) {
      const f = fixture({}, verdict);
      const response = await handleRegistration(join({ ...season, turnstile }), f.env, f.send);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'robot_check' });
      expect(f.database()).toHaveLength(0);
    }
    const f = fixture();
    const response = await handleEvents(signUp(event), f.env, f.send);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'robot_check' });
    expect(f.database()).toHaveLength(0);
  });

  it('accepts a preview\'s token only where previews are allowed (staging)', async () => {
    const preview = { success: true, hostname: 'c5-join.wmt-v2.pages.dev', action: 'join' };
    expect((await handleRegistration(join({ ...season, turnstile: TOKEN }), fixture({}, preview).env, fixture({}, preview).send)).status).toBe(403);
    const f = fixture({ ALLOW_PREVIEW_ORIGINS: 'true' }, preview);
    expect((await handleRegistration(join({ ...season, turnstile: TOKEN }), f.env, f.send)).status).toBe(204);
  });

  it('when Cloudflare itself can\'t answer, the sign-up goes ahead (the limit of 30 a minute is still in front)', async () => {
    for (const verdict of ['down', 'http500', { success: false, 'error-codes': ['internal-error'] }, { success: true, hostname: 'wemovetomorrow.example.test', action: 'join', status: 502 }] as Verdict[]) {
      const f = fixture({}, verdict);
      expect((await handleRegistration(join({ ...season, turnstile: TOKEN }), f.env, f.send)).status).toBe(204);
    }
  });

  it('a wrong or missing secret key never refuses anyone: unchecked, and Sentry hears at once with no personal detail', async () => {
    for (const [code, status] of [['invalid-input-secret', 200], ['missing-input-secret', 200], ['invalid-input-secret', 400], ['missing-input-secret', 401]] as const) {
      vi.mocked(Sentry.captureMessage).mockClear();
      const f = fixture({}, { success: false, 'error-codes': [code], status });
      expect((await handleRegistration(join({ ...season, turnstile: TOKEN }), f.env, f.send)).status).toBe(204);
      expect((await handleEvents(signUp({ ...event, turnstile: TOKEN }), f.env, f.send)).status).toBe(200);
      expect(Sentry.captureMessage).toHaveBeenCalledTimes(2);
      const [message, context] = vi.mocked(Sentry.captureMessage).mock.calls[0]!;
      expect(message).toContain(code);
      expect(context).toMatchObject({ level: 'error', fingerprint: ['turnstile-join-secret', code] });
      const said = JSON.stringify(vi.mocked(Sentry.captureMessage).mock.calls);
      for (const secret of [TOKEN, SECRET, '203.0.113.9', season.email, event.email]) expect(said).not.toContain(secret);
    }
  });

  it('each result is one log line with the result and the form only: never the token, the address or the person', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      const passed = fixture();
      await handleRegistration(join({ ...season, turnstile: TOKEN }), passed.env, passed.send);
      const refused = fixture();
      await handleRegistration(join(season), refused.env, refused.send);
      const off = fixture({ TURNSTILE_JOIN: 'off' });
      await handleRegistration(join(season), off.env, off.send);
      const lines = log.mock.calls.map((call) => String(call[0]));
      expect(lines).toEqual([
        '{"robot_check":"pass","form":"join"}',
        '{"robot_check":"fail","form":"join"}',
        '{"robot_check":"off","form":"join"}',
      ]);
    } finally {
      log.mockRestore();
    }
  });

  it('the per-address limit comes first: the 31st asks nothing of Cloudflare', async () => {
    const f = fixture({}, undefined, false);
    expect((await handleRegistration(join({ ...season, turnstile: TOKEN }), f.env, f.send)).status).toBe(429);
    expect(f.verified).toHaveLength(0);
  });
});
