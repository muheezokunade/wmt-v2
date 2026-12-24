// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handle, type Env } from './handler';

const ENV: Env = {
  SUPABASE_URL: 'https://db.example.test',
  SUPABASE_SERVICE_KEY: 'service',
  PAYSTACK_SECRET_KEY: 'not-a-real-key',
  ALLOWED_ORIGINS: 'http://localhost:5173',
  ALLOW_PREVIEW_ORIGINS: 'true',
};
const SPACE = '0f000000-0000-4000-8000-000000000001';
afterEach(() => vi.unstubAllGlobals());

type Fake = { user?: { id: string; email: string } | null; begin?: () => Response; init?: () => Response };
function fakes(opts: Fake = {}) {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string; headers?: Record<string, string> }) => {
    const body = JSON.parse(init?.body ?? '{}') as Record<string, unknown>;
    calls.push({ url, body });
    if (url.endsWith('/auth/v1/user')) {
      const user = opts.user === undefined ? { id: 'user-1', email: 'member@example.test' } : opts.user;
      return user ? new Response(JSON.stringify(user)) : new Response('{}', { status: 401 });
    }
    if (url.endsWith('/rpc/begin_membership_payment')) {
      return opts.begin?.() ?? new Response(JSON.stringify({ payment_id: 'pay-1', reference: 'wmt_abc', amount_kobo: 500000, currency: 'NGN' }));
    }
    if (url.endsWith('/transaction/initialize')) {
      return opts.init?.() ?? new Response(JSON.stringify({ status: true, data: { access_code: 'ACCESS_test', reference: 'wmt_abc' } }));
    }
    return new Response(null, { status: 204 });
  }));
  return calls;
}

function post(headers: Record<string, string> = {}, space = SPACE) {
  return handle(
    new Request(`https://payments.example.test/v1/checkout?space=${space}`, {
      method: 'POST',
      headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer user-token', ...headers },
    }),
    ENV,
    { later: () => undefined },
  );
}

describe('join and pay (PAY-02)', () => {
  it('checks the sign-in, opens a pending payment and returns Paystack\'s access code', async () => {
    const calls = fakes();
    const response = await post();
    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
    expect(await response.json()).toEqual({ access_code: 'ACCESS_test', reference: 'wmt_abc', amount_kobo: 500000, currency: 'NGN' });
    expect(calls.map((c) => c.url.split('/').pop())).toEqual(['user', 'begin_membership_payment', 'initialize', 'save_checkout_access']);
    expect(calls[1]?.body).toEqual({ p_space: SPACE, p_user: 'user-1', p_email: 'member@example.test' });
    // Paystack gets our reference and amount; the user is the one Supabase Auth named.
    expect(calls[2]?.body).toMatchObject({ email: 'member@example.test', amount: '500000', currency: 'NGN', reference: 'wmt_abc' });
  });

  it('answers the browser\'s preflight for the app, and refuses other sites', async () => {
    fakes();
    const ok = await handle(new Request(`https://p.example.test/v1/checkout?space=${SPACE}`, { method: 'OPTIONS', headers: { Origin: 'https://pay-02.wmt-v2.pages.dev' } }), ENV, { later: () => undefined });
    expect(ok.status).toBe(204);
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('https://pay-02.wmt-v2.pages.dev');
    const calls = fakes();
    expect((await post({ Origin: 'https://evil.example' })).status).toBe(403);
    expect(calls).toEqual([]);
  });

  it('refuses without a sign-in, or with one Supabase doesn\'t recognise', async () => {
    const calls = fakes({ user: null });
    expect((await post({ Authorization: '' })).status).toBe(401);
    expect((await post()).status).toBe(401);
    expect(calls.some((c) => c.url.includes('begin_membership_payment'))).toBe(false);
  });

  it('says when they\'re already paid up or not in the Space', async () => {
    fakes({ begin: () => new Response(JSON.stringify({ code: 'P0001', message: 'already_paid' }), { status: 400 }) });
    const paid = await post();
    expect(paid.status).toBe(409);
    expect(await paid.json()).toEqual({ error: 'already_paid' });
    // Dec-46: owners and admins never pay.
    fakes({ begin: () => new Response(JSON.stringify({ code: 'P0001', message: 'exempt' }), { status: 400 }) });
    const exempt = await post();
    expect(exempt.status).toBe(409);
    expect(await exempt.json()).toEqual({ error: 'exempt' });
    fakes({ begin: () => new Response(JSON.stringify({ code: '42501', message: 'not_allowed' }), { status: 403 }) });
    expect((await post()).status).toBe(403);
    expect((await post({}, 'not-a-space')).status).toBe(400);
  });

  it('F-13: when checkouts are paused, says so with 503 and never asks Paystack', async () => {
    const calls = fakes({ begin: () => new Response(JSON.stringify({ code: 'PT503', message: 'feature_paused', details: 'payments_checkout' }), { status: 503 }) });
    const paused = await post();
    expect(paused.status).toBe(503);
    expect(await paused.json()).toEqual({ error: 'feature_paused' });
    expect(calls.map((c) => c.url.split('/').pop())).toEqual(['user', 'begin_membership_payment']);
  });

  it('if Paystack won\'t start it, the payment is abandoned and nothing is granted', async () => {
    const calls = fakes({ init: () => new Response(JSON.stringify({ status: false, message: 'Invalid key' }), { status: 401 }) });
    const response = await post();
    expect(response.status).toBe(502);
    const abandon = calls.find((c) => c.url.endsWith('/rpc/abandon_payment'));
    expect(abandon?.body).toEqual({ p_reference: 'wmt_abc', p_reason: 'initialize: HTTP 401' });
  });
});

describe('A-05: two checkouts never open two Paystack transactions', () => {
  it('A-05: saves Paystack\'s access code for the new checkout', async () => {
    const calls = fakes();
    expect((await post()).status).toBe(200);
    expect(calls.find((c) => c.url.endsWith('/rpc/save_checkout_access'))?.body).toEqual({ p_reference: 'wmt_abc', p_access_code: 'ACCESS_test' });
  });

  it('A-05: a reused checkout reopens the same transaction and never asks Paystack for another', async () => {
    const calls = fakes({ begin: () => new Response(JSON.stringify({ payment_id: 'pay-1', reference: 'wmt_abc', amount_kobo: 500000, currency: 'NGN', access_code: 'ACCESS_saved', reused: true })) });
    const response = await post();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ access_code: 'ACCESS_saved', reference: 'wmt_abc', amount_kobo: 500000, currency: 'NGN' });
    expect(calls.map((c) => c.url.split('/').pop())).toEqual(['user', 'begin_membership_payment']);
  });

  it('A-05: one still opening, or a card renewal being charged, is a 409 and no Paystack call', async () => {
    for (const reason of ['checkout_open', 'renewal_pending', 'already_leaving']) {
      const calls = fakes({ begin: () => new Response(JSON.stringify({ code: 'P0001', message: reason }), { status: 400 }) });
      const response = await post();
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: reason });
      expect(calls.some((c) => c.url.endsWith('/transaction/initialize'))).toBe(false);
    }
  });
});

describe('Bug 3 (6 Dec): which side Auth refused, and the health check', () => {
  it('a refused sign-in says Auth’s status and code, never the token', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ message: 'Invalid API key', msg: 'Invalid API key' }, { status: 401 })));
    const refused = await post();
    expect(refused.status).toBe(401);
    expect(await refused.json()).toEqual({ error: 'not_signed_in', auth_status: 401, auth_code: 'invalid_api_key' });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 403, error_code: 'bad_jwt', msg: 'invalid JWT' }, { status: 403 })));
    expect(await (await post()).json()).toEqual({ error: 'not_signed_in', auth_status: 403, auth_code: 'bad_jwt' });
    expect(log.mock.calls.map((c) => String(c[0])).join('\n')).not.toContain('user-token');
    log.mockRestore();
  });

  it('/v1/health proves the Worker’s own key works with the database and with Auth', async () => {
    const check = () => handle(new Request('https://payments.example.test/v1/health'), ENV, { later: () => undefined });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/rest/v1/') ? new Response('{}') : new Response('{}', { status: 403 })));
    expect(await (await check()).json()).toEqual({ ok: true, key_set: true, paystack_key_set: true, service_key: true, auth_key: true });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"message":"Invalid API key"}', { status: 401 })));
    expect(await (await check()).json()).toEqual({ ok: true, key_set: true, paystack_key_set: true, service_key: false, auth_key: false });
  });
});

describe('6 Dec: a Worker without its service key says so instead of failing', () => {
  it('checkout answers 401 worker_key_missing (not a 500); health reports key_set false', async () => {
    const noKey = { ...ENV, SUPABASE_SERVICE_KEY: undefined as unknown as string };
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const refused = await handle(new Request(`https://payments.example.test/v1/checkout?space=${SPACE}`, {
      method: 'POST', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer user-token' } }), noKey, { later: () => undefined });
    expect(refused.status).toBe(401);
    expect(await refused.json()).toMatchObject({ auth_status: 0, auth_code: 'worker_key_missing' });
    const health = await handle(new Request('https://payments.example.test/v1/health'), noKey, { later: () => undefined });
    expect(await health.json()).toEqual({ ok: true, key_set: false, paystack_key_set: true, service_key: false, auth_key: false });
  });
});

describe('PAY-06 part 2 (Dec-54): Change card', () => {
  it('starts a ₦50 card-only payment through begin_card_update', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? '{}') as Record<string, unknown>;
      calls.push({ url, body });
      if (url.endsWith('/auth/v1/user')) return Response.json({ id: 'user-1', email: 'member@example.test' });
      if (url.endsWith('/rpc/begin_card_update')) return Response.json({ payment_id: 'pay-c', reference: 'wmt_cabc', amount_kobo: 5000, currency: 'NGN' });
      if (url.endsWith('/transaction/initialize')) return Response.json({ status: true, data: { access_code: 'ACCESS_card', reference: 'wmt_cabc' } });
      return new Response(null, { status: 204 });
    }));
    const response = await handle(new Request(`https://payments.example.test/v1/card/update?space=${SPACE}`, {
      method: 'POST', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer user-token' } }), ENV, { later: () => undefined });
    expect(await response.json()).toMatchObject({ access_code: 'ACCESS_card', reference: 'wmt_cabc', amount_kobo: 5000 });
    const init = calls.find((c) => c.url.endsWith('/transaction/initialize'))!;
    expect(init.body).toMatchObject({ amount: '5000', channels: ['card'], metadata: { kind: 'card_update' } });
  });
});

describe('PLANS-01: a chosen plan', () => {
  const PLAN = '0f000000-0000-4000-8000-000000000012';
  const postPlan = (plan: string, path = '/v1/checkout') => handle(
    new Request(`https://payments.example.test${path}?space=${SPACE}&plan=${plan}`, {
      method: 'POST',
      headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer user-token' },
    }),
    ENV,
    { later: () => undefined },
  );

  it('passes the plan to the database, which sets the amount', async () => {
    const calls = fakes({ begin: () => new Response(JSON.stringify({ payment_id: 'pay-1', reference: 'wmt_abc', amount_kobo: 5000000, currency: 'NGN' })) });
    const response = await postPlan(PLAN);
    expect(response.status).toBe(200);
    expect(calls[1]?.body).toEqual({ p_space: SPACE, p_user: 'user-1', p_email: 'member@example.test', p_plan: PLAN });
    expect(calls[2]?.body).toMatchObject({ amount: '5000000' });
  });

  it('refuses a plan that isn\'t an id before asking anyone', async () => {
    const calls = fakes();
    const response = await postPlan('twelve');
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'bad_plan' });
    expect(calls).toEqual([]);
  });

  it('says why the database refused it', async () => {
    for (const reason of ['plans_off', 'bad_plan', 'plan_change_at_renewal']) {
      fakes({ begin: () => new Response(JSON.stringify({ message: reason }), { status: 400 }) });
      const response = await postPlan(PLAN);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: reason });
    }
  });

  it('never sends a plan with a card change', async () => {
    const calls = fakes();
    // (This fake answers the card RPC with nothing, so the Worker stops there; only the call matters.)
    await postPlan(PLAN, '/v1/card/update').catch(() => undefined);
    expect(calls.find((c) => c.url.endsWith('/rpc/begin_card_update'))?.body).not.toHaveProperty('p_plan');
  });
});
