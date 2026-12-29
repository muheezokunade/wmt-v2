// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from './handler';
import { chargeRenewals } from './renewals';

const ENV: Env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', PAYSTACK_SECRET_KEY: 'not-a-real-key' };
afterEach(() => vi.unstubAllGlobals());

const due = (ref: string) => ({ subscription_id: 's-' + ref, reference: ref, amount_kobo: 500000, currency: 'NGN', email: 'm@example.test', authorization_code: 'AUTH_x' });

function fakes(claim: unknown[], charge: (ref: string) => Response | Promise<Response>) {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    const body = JSON.parse(init?.body ?? '{}') as Record<string, unknown>;
    calls.push({ url, body });
    if (url.endsWith('/rpc/claim_renewals')) return new Response(JSON.stringify(claim));
    if (url.endsWith('/transaction/charge_authorization')) return charge(body.reference as string);
    return new Response(null, { status: 204 });
  }));
  return calls;
}

describe('renewals (PAY-04)', () => {
  it('charges each due renewal on its saved card, with our reference and amount', async () => {
    const calls = fakes([due('wmt_r1')], () => new Response(JSON.stringify({ status: true, data: { status: 'success' } })));
    expect(await chargeRenewals(ENV)).toEqual(['charged']);
    const charge = calls.find((c) => c.url.endsWith('/charge_authorization'));
    expect(charge?.body).toMatchObject({ authorization_code: 'AUTH_x', email: 'm@example.test', amount: '500000', currency: 'NGN', reference: 'wmt_r1' });
    // Success is applied by the verified webhook, not here.
    expect(calls.some((c) => c.url.endsWith('/rpc/renewal_failed'))).toBe(false);
  });

  it('records a refused charge at once (the membership goes past_due and is retried)', async () => {
    const calls = fakes([due('wmt_r2')], () => new Response(JSON.stringify({ status: true, data: { status: 'failed', gateway_response: 'Insufficient Funds' } })));
    expect(await chargeRenewals(ENV)).toEqual(['failed']);
    expect(calls.find((c) => c.url.endsWith('/rpc/renewal_failed'))?.body).toEqual({ p_reference: 'wmt_r2', p_reason: 'Insufficient Funds' });
  });

  it('treats a Paystack error as refused, and leaves a charge still processing to the webhook', async () => {
    const calls = fakes([due('wmt_r3'), due('wmt_r4')], (ref) =>
      ref === 'wmt_r3'
        ? new Response(JSON.stringify({ status: false, message: 'Invalid authorization code' }), { status: 400 })
        : new Response(JSON.stringify({ status: true, data: { status: 'ongoing' } })),
    );
    expect(await chargeRenewals(ENV)).toEqual(['failed', 'pending']);
    expect(calls.filter((c) => c.url.endsWith('/rpc/renewal_failed')).map((c) => c.body.p_reference)).toEqual(['wmt_r3']);
  });

  it('RENEWAL-OUTAGE: Paystack busy (429) or down (500, 502), with or without a body, leaves it pending and tells nobody', async () => {
    const answers: Record<string, Response> = {
      wmt_o1: new Response(JSON.stringify({ status: false, message: 'Too many requests' }), { status: 429 }),
      wmt_o2: new Response(JSON.stringify({ status: false, message: 'Internal server error' }), { status: 500 }),
      wmt_o3: new Response('<html>Bad gateway</html>', { status: 502 }),
      wmt_o4: new Response(null, { status: 502 }),
      wmt_o5: new Response(null, { status: 429 }),
      wmt_o6: new Response('', { status: 503 }),
    };
    const calls = fakes(Object.keys(answers).map(due), (ref) => answers[ref]!);
    expect(await chargeRenewals(ENV)).toEqual(['pending', 'pending', 'pending', 'pending', 'pending', 'pending']);
    expect(calls.some((c) => c.url.endsWith('/rpc/renewal_failed'))).toBe(false);
  });

  it('RENEWAL-OUTAGE: a real refusal is still counted, once, even when it comes with a 5xx', async () => {
    const calls = fakes([due('wmt_o7'), due('wmt_o8')], (ref) =>
      ref === 'wmt_o7'
        ? new Response(JSON.stringify({ status: true, data: { status: 'failed', gateway_response: 'Declined' } }), { status: 502 })
        : new Response(JSON.stringify({ status: true, data: { status: 'failed', gateway_response: 'Insufficient Funds' } })),
    );
    expect(await chargeRenewals(ENV)).toEqual(['failed', 'failed']);
    expect(calls.filter((c) => c.url.endsWith('/rpc/renewal_failed')).map((c) => c.body)).toEqual([
      { p_reference: 'wmt_o7', p_reason: 'Declined' },
      { p_reference: 'wmt_o8', p_reason: 'Insufficient Funds' },
    ]);
  });

  it('a bank that wants an OTP (or PIN, or approval) is recorded at once, so the member renews from Membership (PAY-08)', async () => {
    const calls = fakes([due('wmt_r6'), due('wmt_r7'), due('wmt_r8')], (ref) =>
      new Response(JSON.stringify({ status: true, data: { status: ref === 'wmt_r6' ? 'send_otp' : ref === 'wmt_r7' ? 'send_pin' : 'open_url' } })),
    );
    expect(await chargeRenewals(ENV)).toEqual(['needs_member', 'needs_member', 'needs_member']);
    expect(calls.filter((c) => c.url.endsWith('/rpc/renewal_failed')).map((c) => c.body)).toEqual([
      { p_reference: 'wmt_r6', p_reason: 'needs_member: Your bank asked for a one-time code' },
      { p_reference: 'wmt_r7', p_reason: 'needs_member: Your bank asked for your card PIN' },
      { p_reference: 'wmt_r8', p_reason: 'needs_member: Your bank asked you to approve the payment' },
    ]);
  });

  it('a network failure leaves the payment pending (nothing is marked failed)', async () => {
    const calls = fakes([due('wmt_r5')], () => Promise.reject(new Error('network')));
    expect(await chargeRenewals(ENV)).toEqual(['pending']);
    expect(calls.some((c) => c.url.endsWith('/rpc/renewal_failed'))).toBe(false);
  });

  it('does nothing when nothing is due', async () => {
    const calls = fakes([], () => new Response('{}'));
    expect(await chargeRenewals(ENV)).toEqual([]);
    expect(calls.map((c) => c.url.split('/').pop())).toEqual(['payment_queue_age', 'claim_renewals']);
  });
});
