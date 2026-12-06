// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_BODY, SIGNATURE_TOLERANCE_S, handle, hmacSha512Hex, retryDue, sameText, type Env } from './handler';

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
  await Promise.all(later.mock.calls.map((c) => c[0] as Promise<unknown>));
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

describe('Paystack-Signature with the webhook signing secret (PAY-03 follow-up)', () => {
  const SIGNED: Env = { ...ENV, PAYSTACK_WEBHOOK_SECRET: 'whsec_not-a-real-secret' };
  const now = () => Math.floor(Date.now() / 1000);
  const sig = async (raw: string, t: number, secret = SIGNED.PAYSTACK_WEBHOOK_SECRET!) =>
    `t=${t},v1=whk_test:${await hmacSha512Hex(secret, `${t}.${raw}`)}`;
  async function send(headers: Record<string, string>, raw = JSON.stringify(EVENT), env = SIGNED) {
    const later = vi.fn();
    const response = await handle(
      new Request('https://payments.example.test/v1/paystack/webhook', { method: 'POST', headers, body: raw }),
      env,
      { later },
    );
    // Finish the work the Worker leaves for after the reply, so it can't spill into the next test.
    await Promise.all(later.mock.calls.map((c) => c[0] as Promise<unknown>));
    return { response, later };
  }

  it('accepts a fresh Paystack-Signature (HMAC-SHA512 of t.body with the whole whsec_ secret)', async () => {
    fakes();
    const raw = JSON.stringify(EVENT);
    const { response, later } = await send({ 'paystack-signature': await sig(raw, now()) }, raw);
    expect(response.status).toBe(200);
    expect(await later.mock.calls[0]?.[0]).toBe('applied');
  });

  it('accepts either v1 while a secret rotates, and ignores fields it doesn\'t know', async () => {
    fakes();
    const raw = JSON.stringify(EVENT);
    const t = now();
    const good = await sig(raw, t);
    const old = await sig(raw, t, 'whsec_old');
    const header = `${old},v1=${good.split('v1=')[1]},v2=whk_x:zz`;
    expect((await send({ 'paystack-signature': header }, raw)).response.status).toBe(200);
  });

  it('refuses a stale t (more than 5 minutes either way), and stores nothing', async () => {
    const { calls } = fakes();
    const raw = JSON.stringify(EVENT);
    for (const t of [now() - SIGNATURE_TOLERANCE_S - 5, now() + SIGNATURE_TOLERANCE_S + 5]) {
      const { response, later } = await send({ 'paystack-signature': await sig(raw, t) }, raw);
      expect(response.status).toBe(401);
      expect(later).not.toHaveBeenCalled();
    }
    expect(calls).toEqual([]);
  });

  it('refuses a wrong key, a changed body and a malformed header', async () => {
    const { calls } = fakes();
    const raw = JSON.stringify(EVENT);
    const t = now();
    expect((await send({ 'paystack-signature': await sig(raw, t, 'whsec_wrong') }, raw)).response.status).toBe(401);
    expect((await send({ 'paystack-signature': await sig(raw, t) }, raw.replace('500000', '5000000'))).response.status).toBe(401);
    expect((await send({ 'paystack-signature': `t=${t},t=${t},v1=whk_x:${'a'.repeat(128)}` }, raw)).response.status).toBe(401);
    expect((await send({ 'paystack-signature': 'garbage' }, raw)).response.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('when Paystack-Signature is there it decides: a valid deprecated header doesn\'t rescue a stale one', async () => {
    fakes();
    const raw = JSON.stringify(EVENT);
    const { response } = await send(
      { 'paystack-signature': await sig(raw, now() - 3600), 'x-paystack-signature': await hmacSha512Hex(ENV.PAYSTACK_SECRET_KEY, raw) },
      raw,
    );
    expect(response.status).toBe(401);
  });

  it('falls back to X-Paystack-Signature while the new header is absent', async () => {
    fakes();
    const raw = JSON.stringify(EVENT);
    expect((await send({ 'x-paystack-signature': await hmacSha512Hex(ENV.PAYSTACK_SECRET_KEY, raw) }, raw)).response.status).toBe(200);
    expect((await send({ 'x-paystack-signature': 'nope' }, raw)).response.status).toBe(401);
  });
});

describe('PAY-08 sweep (audit, 6 Dec): a paid payment we missed is applied within a minute', () => {
  it('verifies the recent pending payments and applies only the ones Paystack says are paid', async () => {
    const { sweepPending } = await import('./handler');
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url);
      if (url.endsWith('/rpc/pending_payments_to_verify')) return Response.json([{ reference: 'wmt_paid' }, { reference: 'wmt_abandoned' }]);
      if (url.endsWith('/transaction/verify/wmt_paid')) return Response.json({ status: true, data: { status: 'success', reference: 'wmt_paid', amount: 500000 } });
      if (url.endsWith('/transaction/verify/wmt_abandoned')) return Response.json({ status: true, data: { status: 'abandoned', reference: 'wmt_abandoned' } });
      if (url.endsWith('/rpc/apply_payment_success')) return Response.json('applied');
      return new Response('{}', { status: 404 });
    }));
    const env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', PAYSTACK_SECRET_KEY: 'sk_test_x' } as Parameters<typeof sweepPending>[0];
    expect(await sweepPending(env)).toBe(1);
    expect(calls.filter((url) => url.endsWith('/rpc/apply_payment_success'))).toHaveLength(1);
    vi.unstubAllGlobals();
  });
});
