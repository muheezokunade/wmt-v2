// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handle, type Env } from './handler';

const ENV: Env = {
  SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', PAYSTACK_SECRET_KEY: 'not-a-real-key',
  ALLOWED_ORIGINS: 'http://localhost:5173', ALLOW_PREVIEW_ORIGINS: 'true',
};
const REF = 'wmt_0123456789abcdef0123456789abcdef';
afterEach(() => vi.unstubAllGlobals());

type Opts = { owner?: string; status?: string; paystack?: string | null; apply?: string; limit?: 'ok' | 'over' | 'missing' };
function fakes(o: Opts = {}) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url.split('?')[0]!.split('/').slice(-2).join('/'));
    if (url.endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: 'user-1', email: 'm@example.test' }));
    if (url.includes('/rest/v1/payments?')) return new Response(JSON.stringify([{ user_id: o.owner ?? 'user-1', status: o.status ?? 'pending' }]));
    if (url.includes('api.paystack.co/transaction/verify')) {
      return o.paystack === null
        ? new Response('down', { status: 503 })
        : new Response(JSON.stringify({ status: true, data: { status: o.paystack ?? 'success', amount: 500000, currency: 'NGN', reference: REF } }));
    }
    if (url.endsWith('/rpc/payment_verify_hit')) {
      if (o.limit === 'over') return new Response(JSON.stringify({ code: 'PT429', message: 'slow_down' }), { status: 429 });
      if (o.limit === 'missing') return new Response(JSON.stringify({ code: 'PGRST202' }), { status: 404 });
      return new Response(null, { status: 204 });
    }
    if (url.endsWith('/rpc/apply_payment_success')) return new Response(JSON.stringify(o.apply ?? 'applied'));
    return new Response(null, { status: 204 });
  }));
  return calls;
}
const post = (ref = REF) =>
  handle(new Request(`https://p.example.test/v1/payments/verify?reference=${ref}`, {
    method: 'POST', headers: { Origin: 'http://localhost:5173', Authorization: 'Bearer user-token' },
  }), ENV, { later: () => undefined });

describe('verify on return (PAY-08)', () => {
  it('verifies the member\'s own payment with Paystack and applies it at once', async () => {
    const calls = fakes();
    const response = await post();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'applied' });
    expect(calls).toEqual(['v1/user', 'rpc/payment_verify_hit', 'v1/payments', 'verify/' + REF, 'rpc/apply_payment_success']);
  });

  it('says "already" when the webhook got there first (nothing applied twice)', async () => {
    const calls = fakes({ status: 'success' });
    expect(await (await post()).json()).toEqual({ status: 'already' });
    expect(calls.some((c) => c.includes('apply_payment_success'))).toBe(false);
  });

  it('leaves it to the webhook when Paystack hasn\'t finished, or can\'t be reached', async () => {
    fakes({ paystack: 'ongoing' });
    expect(await (await post()).json()).toEqual({ status: 'pending' });
    const calls = fakes({ paystack: null });
    expect(await (await post()).json()).toEqual({ status: 'pending' });
    expect(calls.some((c) => c.includes('apply_payment_success'))).toBe(false);
  });

  it('refuses someone else\'s payment, a bad reference and another site', async () => {
    fakes({ owner: 'someone-else' });
    expect((await post()).status).toBe(404);
    expect((await post('not-ours')).status).toBe(400);
    fakes();
    const other = await handle(new Request(`https://p.example.test/v1/payments/verify?reference=${REF}`, {
      method: 'POST', headers: { Origin: 'https://evil.example', Authorization: 'Bearer user-token' },
    }), ENV, { later: () => undefined });
    expect(other.status).toBe(403);
  });

  it('F-11: refuses a verify past the member\'s hourly limit with 429, without asking Paystack', async () => {
    const calls = fakes({ limit: 'over' });
    const response = await post();
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: 'slow_down' });
    expect(calls).toEqual(['v1/user', 'rpc/payment_verify_hit']);
  });

  it('F-11: still verifies when the limit can\'t be counted (a database a migration behind)', async () => {
    fakes({ limit: 'missing' });
    expect(await (await post()).json()).toEqual({ status: 'applied' });
  });
});
