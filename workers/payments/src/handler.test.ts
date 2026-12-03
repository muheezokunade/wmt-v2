// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_BODY, handle, hmacSha512Hex, retryDue, sameText, type Env } from './handler';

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

/**
 * A fake database that behaves like record_webhook_event / mark_webhook_event (a replay is processed
 * again only while the last result isn't final), and a fake Paystack whose verify can fail.
 */
const FINAL = ['applied', 'already', 'mismatch', 'ignored', 'unknown'];
function fakes(opts: { verifyFails?: () => boolean } = {}) {
  const results = new Map<string, string | null>();
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    const name = url.split('/').pop() ?? '';
    const args = JSON.parse(init?.body ?? '{}') as Record<string, unknown>;
    calls.push(url.includes('api.paystack.co') ? 'paystack.verify' : name);
    if (name === 'record_webhook_event') {
      const key = args.p_key as string;
      const isNew = !results.has(key);
      const last = results.get(key) ?? null;
      const process = isNew || (last !== null && !FINAL.includes(last));
      if (isNew) results.set(key, null);
      if (process && !isNew) results.set(key, null); // claimed
      return new Response(JSON.stringify([{ id: key, is_new: isNew, process }]));
    }
    if (name === 'mark_webhook_event') {
      results.set(args.p_id as string, args.p_result as string);
      return new Response(null, { status: 204 });
    }
    if (name === 'due_webhook_retries') {
      const due = [...results].filter(([, r]) => r !== null && !FINAL.includes(r)).map(([id]) => ({ id, event: 'charge.success', payload: EVENT }));
      return new Response(JSON.stringify(due));
    }
    if (url.includes('api.paystack.co')) {
      if (opts.verifyFails?.()) return new Response('upstream down', { status: 503 });
      return new Response(JSON.stringify({ status: true, data: { status: 'success', amount: 500000, currency: 'NGN', reference: 'wmt-0001' } }));
    }
    if (name === 'apply_payment_success') return new Response(JSON.stringify('applied'));
    return new Response(null, { status: 204 });
  }));
  return { calls, results };
}

describe('the Paystack webhook (PAY-03)', () => {
  it('checks the signature (HMAC-SHA512 of the raw body) and never stores an unsigned request', async () => {
    const { calls } = fakes();
    const { response, later } = await post(EVENT, false);
    expect(response.status).toBe(401);
    expect(later).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    expect(sameText('abc', 'abc')).toBe(true);
    expect(sameText('abc', 'abd')).toBe(false);
  });

  it('replies 200 at once and processes a new event: verify with Paystack, then apply', async () => {
    const { calls } = fakes();
    const { response, later } = await post(EVENT);
    expect(response.status).toBe(200);
    expect(later).toHaveBeenCalledTimes(1);
    expect(await later.mock.calls[0]?.[0]).toBe('applied');
    expect(calls).toEqual(['record_webhook_event', 'paystack.verify', 'apply_payment_success', 'mark_webhook_event']);
  });

  it('done when: replaying the same webhook 5 times changes nothing after the first', async () => {
    const { calls } = fakes();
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
    const { calls } = fakes();
    const { later } = await post({ event: 'transfer.success', data: { id: 7 } });
    expect(await later.mock.calls[0]?.[0]).toBe('ignored');
    expect(calls).not.toContain('apply_payment_success');
  });

  it('refuses a body over 64 KB before checking anything', async () => {
    const { calls } = fakes();
    const { response } = await post({ event: 'charge.success', data: { pad: 'x'.repeat(MAX_BODY) } });
    expect(response.status).toBe(413);
    expect(calls).toEqual([]);
  });

  it('a failed verify is retried on the replay, and applied once', async () => {
    let fail = true;
    const { calls } = fakes({ verifyFails: () => fail });
    const first = await post(EVENT);
    expect(await first.later.mock.calls[0]?.[0]).toBe('verify_failed');
    fail = false;
    const replay = await post(EVENT);
    expect(await replay.later.mock.calls[0]?.[0]).toBe('applied');
    const again = await post(EVENT);
    expect(again.later).not.toHaveBeenCalled();
    expect(calls.filter((c) => c === 'apply_payment_success')).toHaveLength(1);
  });

  it('the 5-minute sweep re-verifies what failed, without waiting for Paystack', async () => {
    let fail = true;
    fakes({ verifyFails: () => fail });
    const first = await post(EVENT);
    expect(await first.later.mock.calls[0]?.[0]).toBe('verify_failed');
    fail = false;
    expect(await retryDue(ENV)).toEqual(['applied']);
    expect(await retryDue(ENV)).toEqual([]);
  });
});
