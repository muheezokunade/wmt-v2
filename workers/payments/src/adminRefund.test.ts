// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { handle, type Env } from './handler';

afterEach(() => vi.unstubAllGlobals());

const env: Env = {
  SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'mock-service',
  PAYSTACK_SECRET_KEY: 'sk_test_mock', ALLOWED_ORIGINS: 'https://app.example.test',
};
const space = '00000000-0000-0000-0000-000000000001';
const payment = '00000000-0000-0000-0000-000000000002';
const reference = 'wmt_refund_00000000000000000000000000000001';
const actor = '00000000-0000-0000-0000-000000000003';
const request = () => new Request('https://worker.example.test/v1/admin/refunds', {
  method: 'POST',
  headers: { Authorization: 'Bearer signed-in-test-user', Origin: 'https://app.example.test', 'Content-Type': 'application/json' },
  body: JSON.stringify({ space, payment, reason: 'Duplicate payment' }),
});

it('starts a test refund only after the authenticated actor passes the database check', async () => {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    calls.push(url);
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: actor });
    if (url.endsWith('/reserve_admin_refund')) {
      expect(JSON.parse(String(init.body))).toEqual({ p_space: space, p_payment: payment, p_actor: actor, p_reason: 'Duplicate payment' });
      return Response.json({ request: reference, payment_reference: 'fixture-payment', payment_id: 42, amount: 500000,
        currency: 'NGN', provider_status: null });
    }
    if (url === 'https://api.paystack.co/refund') {
      expect(JSON.parse(String(init.body))).toEqual({ transaction: 'fixture-payment', amount: 500000, currency: 'NGN', reference });
      return Response.json({ status: true, data: { id: 71, transaction: { id: 42 }, domain: 'test', amount: 500000,
        currency: 'NGN', reference, status: 'pending' } });
    }
    if (url.endsWith('/record_admin_refund_update')) {
      expect(JSON.parse(String(init.body))).toEqual({ p_request: reference, p_provider_id: 71, p_state: 'pending' });
      return new Response(null, { status: 204 });
    }
    throw new Error('unexpected request');
  }));
  const response = await handle(request(), env, { later: vi.fn() });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: 'pending' });
  expect(calls).toHaveLength(4);
});

it('does not call Paystack when the caller lacks Space permission or when test mode is unavailable', async () => {
  const fetcher = vi.fn(async (url: string) => url.endsWith('/auth/v1/user')
    ? Response.json({ id: actor })
    : Response.json({ message: 'not_allowed' }, { status: 403 }));
  vi.stubGlobal('fetch', fetcher);
  expect((await handle(request(), { ...env, PAYSTACK_SECRET_KEY: 'mock-disabled' }, { later: vi.fn() })).status).toBe(503);
  expect(fetcher).not.toHaveBeenCalled();
  expect((await handle(request(), env, { later: vi.fn() })).status).toBe(403);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
