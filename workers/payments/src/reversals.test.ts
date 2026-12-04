// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { process, transactionReference, type Env } from './handler';

const ENV: Env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', PAYSTACK_SECRET_KEY: 'not-a-real-key' };
const REF = 'wmt_0123456789abcdef0123456789abcdef';
afterEach(() => vi.unstubAllGlobals());

function fakes(txStatus: string | null) {
  const rpcs: Array<{ name: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    if (url.includes('api.paystack.co/transaction/verify')) {
      return txStatus === null
        ? new Response('down', { status: 503 })
        : new Response(JSON.stringify({ status: true, data: { status: txStatus, reference: REF, amount: 500000 } }));
    }
    const name = url.split('/').pop() ?? '';
    rpcs.push({ name, body: JSON.parse(init?.body ?? '{}') as Record<string, unknown> });
    if (name === 'mark_webhook_event') return new Response(null, { status: 204 });
    return new Response(JSON.stringify('applied'));
  }));
  return rpcs;
}

describe('refunds, chargebacks and disputes (PAY-08)', () => {
  it('finds the transaction in a refund or a dispute', () => {
    expect(transactionReference({ transaction_reference: REF })).toBe(REF);
    expect(transactionReference({ transaction: { reference: REF } })).toBe(REF);
    expect(transactionReference({})).toBeNull();
  });

  it('applies a processed refund once Paystack shows the transaction reversed', async () => {
    const rpcs = fakes('reversed');
    expect(await process(ENV, 'e1', 'refund.processed', { transaction_reference: REF, amount: '500000', status: 'processed' })).toBe('applied');
    expect(rpcs.find((r) => r.name === 'apply_payment_reversal')?.body).toEqual({ p_reference: REF, p_kind: 'refund', p_amount_kobo: 500000, p_refund_id: null });
  });

  it('does nothing on the webhook alone: not reversed at Paystack, or Paystack unreachable', async () => {
    let rpcs = fakes('success');
    expect(await process(ENV, 'e2', 'refund.processed', { transaction_reference: REF, amount: '500000' })).toBe('not_reversed');
    expect(rpcs.some((r) => r.name === 'apply_payment_reversal')).toBe(false);
    rpcs = fakes(null);
    expect(await process(ENV, 'e3', 'refund.processed', { transaction_reference: REF, amount: '500000' })).toBe('verify_failed');
    expect(rpcs.some((r) => r.name === 'apply_payment_reversal')).toBe(false);
  });

  it('records an opened dispute; applies a lost one as a chargeback; records a won one', async () => {
    let rpcs = fakes('reversed');
    await process(ENV, 'e4', 'charge.dispute.create', { id: 7, status: 'awaiting-merchant-feedback', transaction: { reference: REF } });
    expect(rpcs.find((r) => r.name === 'record_payment_dispute')?.body).toEqual({ p_reference: REF, p_status: 'awaiting-merchant-feedback' });
    rpcs = fakes('reversed');
    await process(ENV, 'e5', 'charge.dispute.resolve', { id: 7, resolution: 'merchant-accepted', refund_amount: 500000, transaction: { reference: REF } });
    expect(rpcs.find((r) => r.name === 'apply_payment_reversal')?.body).toMatchObject({ p_reference: REF, p_kind: 'chargeback', p_amount_kobo: 500000 });
    rpcs = fakes('success');
    await process(ENV, 'e6', 'charge.dispute.resolve', { id: 7, resolution: 'declined', transaction: { reference: REF } });
    expect(rpcs.some((r) => r.name === 'apply_payment_reversal')).toBe(false);
    expect(rpcs.find((r) => r.name === 'record_payment_dispute')?.body).toEqual({ p_reference: REF, p_status: 'resolved: declined' });
  });
});
