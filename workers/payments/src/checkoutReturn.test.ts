// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyReturn } from './checkout';
import type { Env } from './handler';

const APP = 'https://app.example.test';
const REF = 'wmt_qa98765432';
const ENV: Env = {
  SUPABASE_URL: 'https://db.example.test',
  SUPABASE_SERVICE_KEY: 'local-test-placeholder',
  PAYSTACK_SECRET_KEY: 'local-test-placeholder',
  ALLOWED_ORIGINS: APP,
};
const USER = '09999999-0000-4000-8000-000000000001';
const DETAILS = { status: 'success', reference: REF, amount: 500000, currency: 'NGN' };

afterEach(() => vi.unstubAllGlobals());

function request() {
  const url = new URL('https://payments.example.test/v1/payments/verify');
  url.searchParams.set('reference', REF);
  return verifyReturn(new Request(url, { headers: { Origin: APP, Authorization: 'Bearer test-fixture' } }), url, ENV);
}

function fixtures({ verified = DETAILS, already = false }: { verified?: typeof DETAILS; already?: boolean } = {}) {
  let settled = already;
  const apply = vi.fn((args: unknown) => {
    expect(args).toEqual({ p_reference: REF, p_verified: verified });
    const result = verified.amount === DETAILS.amount ? 'applied' : 'mismatch';
    settled = result === 'applied';
    return Response.json(result);
  });
  const verify = vi.fn(() => Response.json({ status: true, data: verified }));
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    if (url.origin === ENV.SUPABASE_URL && url.pathname === '/auth/v1/user') {
      return Response.json({ id: USER, email: 'return-proof@example.test' });
    }
    if (url.origin === ENV.SUPABASE_URL && url.pathname === '/rest/v1/payments') {
      expect(url.searchParams.get('reference')).toBe('eq.' + REF);
      return Response.json([{ user_id: USER, status: settled ? 'success' : 'pending' }]);
    }
    if (url.origin === 'https://api.paystack.co' && url.pathname === '/transaction/verify/' + REF) return verify();
    if (url.origin === ENV.SUPABASE_URL && url.pathname === '/rest/v1/rpc/apply_payment_success') {
      if (typeof init?.body !== 'string') throw new Error('Missing gateway verification body');
      return apply(JSON.parse(init.body));
    }
    throw new Error('Unexpected test fetch: ' + url.pathname);
  }));
  return { apply, verify };
}

describe('PAY-08 checkout return on synthetic responses', () => {
  it('awaits gateway verification and settles the payment before returning, then skips an already-applied return', async () => {
    const { apply, verify } = fixtures();
    const initial = await request();
    expect(initial.status).toBe(200);
    expect(await initial.json()).toEqual({ status: 'applied' });
    const repeated = await request();
    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toEqual({ status: 'already' });
    expect(verify).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('does not claim success when the verified amount mismatches', async () => {
    const { apply } = fixtures({ verified: { ...DETAILS, amount: 499999 } });
    const res = await request();
    expect(await res.json()).toEqual({ status: 'mismatch' });
    expect(apply).toHaveBeenCalledTimes(1);
  });
});
