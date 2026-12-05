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
    expect(calls.map((c) => c.url.split('/').pop())).toEqual(['user', 'begin_membership_payment', 'initialize']);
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

  it('if Paystack won\'t start it, the payment is abandoned and nothing is granted', async () => {
    const calls = fakes({ init: () => new Response(JSON.stringify({ status: false, message: 'Invalid key' }), { status: 401 }) });
    const response = await post();
    expect(response.status).toBe(502);
    const abandon = calls.find((c) => c.url.endsWith('/rpc/abandon_payment'));
    expect(abandon?.body).toEqual({ p_reference: 'wmt_abc', p_reason: 'initialize: HTTP 401' });
  });
});
