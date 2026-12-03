// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handle, hmacSha512Hex, sameText, type Env } from './handler';

const ENV: Env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', PAYSTACK_SECRET_KEY: 'not-a-real-key' };
afterEach(() => vi.unstubAllGlobals());

const EVENT = { event: 'charge.success', data: { reference: 'wmt-0001', amount: 500000, id: 41 } };
async function post(body: unknown, sign = true, later = vi.fn()) {
  const raw = JSON.stringify(body);
  const signature = sign ? await hmacSha512Hex(ENV.PAYSTACK_SECRET_KEY, raw) : 'nope';
  const response = await handle(
    new Request('https://payments.example.test/v1/paystack/webhook', { method: 'POST', headers: { 'x-paystack-signature': signature }, body: raw }),
    ENV,
    { later },
  );
  return { response, later };
}

/** A fake database that remembers events like record_webhook_event does, and a fake Paystack. */
function fakes() {
  const seen = new Set<string>();
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    const name = url.split('/').pop() ?? '';
    calls.push(url.includes('api.paystack.co') ? 'paystack.verify' : name);
    if (name === 'record_webhook_event') {
      const key = JSON.parse(init?.body ?? '{}').p_key as string;
      const isNew = !seen.has(key);
      seen.add(key);
      return new Response(JSON.stringify([{ id: `e-${key}`, is_new: isNew }]));
    }
    if (url.includes('api.paystack.co')) return new Response(JSON.stringify({ status: true, data: { status: 'success', amount: 500000, currency: 'NGN', reference: 'wmt-0001' } }));
    if (name === 'apply_payment_success') return new Response(JSON.stringify('applied'));
    return new Response(null, { status: 204 });
  }));
  return calls;
}

describe('the Paystack webhook (PAY-03)', () => {
  it('checks the signature (HMAC-SHA512 of the raw body)', async () => {
    fakes();
    const { response, later } = await post(EVENT, false);
    expect(response.status).toBe(401);
    expect(later).not.toHaveBeenCalled();
    expect(sameText('abc', 'abc')).toBe(true);
    expect(sameText('abc', 'abd')).toBe(false);
  });

  it('replies 200 at once and processes a new event: verify with Paystack, then apply', async () => {
    const calls = fakes();
    const { response, later } = await post(EVENT);
    expect(response.status).toBe(200);
    expect(later).toHaveBeenCalledTimes(1);
    expect(await later.mock.calls[0]?.[0]).toBe('applied');
    expect(calls).toEqual(['record_webhook_event', 'paystack.verify', 'apply_payment_success', 'mark_webhook_event']);
  });

  it('done when: replaying the same webhook 5 times changes nothing after the first', async () => {
    const calls = fakes();
    const later = vi.fn();
    for (let i = 0; i < 5; i += 1) {
      const { response } = await post(EVENT, true, later);
      expect(response.status).toBe(200);
    }
    expect(later).toHaveBeenCalledTimes(1);
    await later.mock.calls[0]?.[0];
    expect(calls.filter((c) => c === 'apply_payment_success')).toHaveLength(1);
    expect(calls.filter((c) => c === 'record_webhook_event')).toHaveLength(5);
  });

  it('notes other events without touching payments', async () => {
    const calls = fakes();
    const { later } = await post({ event: 'transfer.success', data: { id: 7 } });
    expect(await later.mock.calls[0]?.[0]).toBe('ignored');
    expect(calls).not.toContain('apply_payment_success');
  });
});
