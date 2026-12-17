// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handle, hmacSha512Hex, type Env } from './handler';
import { reconcile } from './reconcile';
import { storeMissing, storeRoom, sweepStore, visitor } from './store';

const env: Env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', PAYSTACK_SECRET_KEY: 'sk_test_example', ALLOWED_ORIGINS: 'https://app.example.test' };
const ID = 'd0500000-0000-4000-8000-000000000001';
const bag = { items: [{ product_id: ID, variant_ids: [ID], quantity: 1 }], delivery_id: ID, buyer: { name: 'Sample Buyer', email: 'Buyer@example.test', phone: '0800 000 0000', address: '5 Sample Street' } };
const opened = { order_code: 'c0de', reference: 'wmtstore_1', amount_kobo: 800000, currency: 'NGN', email: 'buyer@example.test' };

type Call = { url: string; body: Record<string, unknown> };
let calls: Call[] = [];
let answers: Record<string, unknown | (() => Response)> = {};
beforeEach(() => {
  calls = []; answers = {};
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const name = url.replace(/^.*\/rpc\//, '').replace(/^https:\/\/api\.paystack\.co\//, 'paystack/').replace(/\?.*/, '');
    calls.push({ url: name, body: init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {} });
    const key = Object.keys(answers).find((k) => name.startsWith(k));
    const answer = key === undefined ? null : answers[key];
    return typeof answer === 'function' ? (answer as () => Response)() : new Response(JSON.stringify(answer ?? null), { status: 200 });
  }));
});
afterEach(() => vi.unstubAllGlobals());
const names = () => calls.map((c) => c.url);
const buy = (body: unknown = bag, origin = 'https://app.example.test') => handle(new Request('https://pay.example.test/v1/store/checkout', { method: 'POST', headers: { Origin: origin, 'CF-Connecting-IP': '203.0.113.9' }, body: JSON.stringify(body) }), env, { later: () => undefined });
const refused = (why: string, status = 400) => () => new Response(JSON.stringify({ message: why }), { status });

describe('G-05b: buying', () => {
  it('opens an order, then a payment for the total our database gave', async () => {
    answers = { begin_store_order: opened, 'paystack/transaction/initialize': { status: true, data: { access_code: 'acc' } } };
    const response = await buy({ ...bag, amount: 1, items: [{ ...bag.items[0], price_kobo: 1 }] });
    expect([response.status, await response.json()]).toEqual([200, { access_code: 'acc', order_code: 'c0de' }]);
    expect(names()).toEqual(['begin_store_order', 'paystack/transaction/initialize']);
    expect(calls[1]!.body).toMatchObject({ amount: '800000', currency: 'NGN', reference: 'wmtstore_1' });
    expect(JSON.stringify(calls[1]!.body), 'Paystack gets the email and nothing else about them').not.toMatch(/Sample Buyer|0800|Sample Street/);
    expect(JSON.stringify(calls[0]!.body), 'no address of theirs is kept for the limit').not.toContain('203.0.113.9');
  });

  it('passes on why an order was refused, and starts no payment', async () => {
    for (const [why, status] of [['sold_out', 409], ['not_dropped', 409], ['feature_paused', 503], ['bad_buyer', 400]] as const) {
      calls = []; answers = { begin_store_order: refused(why) };
      const response = await buy();
      expect([response.status, await response.json()]).toEqual([status, { error: why }]);
      expect(names()).toEqual(['begin_store_order']);
    }
    answers = { begin_store_order: refused('slow down', 429) };
    expect((await buy()).status).toBe(429);
  });

  it('gives the stock back when Paystack refuses, but not when it can’t tell', async () => {
    answers = { begin_store_order: opened, 'paystack/transaction/initialize': refused('no', 400) };
    expect((await buy()).status).toBe(502);
    expect(names()).toContain('drop_store_order');
    calls = []; answers = { begin_store_order: opened, 'paystack/transaction/initialize': () => { throw new TypeError('network'); } };
    expect((await buy()).status).toBe(502);
    expect(names(), 'a payment may exist, so the sweep asks first').not.toContain('drop_store_order');
  });

  it('refuses anything but a test key, before any stock is taken', async () => {
    const response = await handle(new Request('https://pay.example.test/v1/store/checkout', { method: 'POST', headers: { Origin: 'https://app.example.test' }, body: JSON.stringify(bag) }), { ...env, PAYSTACK_SECRET_KEY: 'mock-not-test' }, { later: () => undefined });
    expect([response.status, await response.json()]).toEqual([503, { error: 'test_mode_only' }]);
    expect(names()).toEqual([]);
  });

  it('refuses other sites, and bodies that aren’t a bag, before touching the database', async () => {
    expect((await buy(bag, 'https://evil.example.test')).status).toBe(403);
    for (const body of [null, 'x', {}, { ...bag, delivery_id: 'x' }, { ...bag, buyer: { name: 'x'.repeat(20_000) } }]) expect((await buy(body)).status).toBeGreaterThanOrEqual(400);
    expect(calls).toEqual([]);
  });

  it('knows a visitor again without keeping their address', async () => {
    const from = (ip: string) => visitor(new Request('https://x.test', { headers: { 'CF-Connecting-IP': ip } }), env);
    expect(await from('203.0.113.9')).toBe(await from('203.0.113.9'));
    expect(await from('203.0.113.9')).not.toBe(await from('203.0.113.10'));
    expect(await from('203.0.113.9')).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('G-05b: what Paystack tells us', () => {
  const event = async (name: string, data: Record<string, unknown>) => {
    const body = JSON.stringify({ event: name, data });
    const work: Promise<unknown>[] = [];
    answers.record_webhook_event = [{ id: 'e1', is_new: true, process: true }];
    await handle(new Request('https://pay.example.test/v1/paystack/webhook', { method: 'POST', headers: { 'x-paystack-signature': await hmacSha512Hex(env.PAYSTACK_SECRET_KEY, body) }, body }), env, { later: (p) => { work.push(p); } });
    await Promise.all(work);
  };

  it('a paid order is checked with Paystack and marked paid, never as a membership', async () => {
    answers = { 'paystack/transaction/verify': { status: true, data: { status: 'success', reference: 'wmtstore_1', amount: 800000, currency: 'NGN', id: 7, paid_at: 'now', customer: { email: 'buyer@example.test' }, authorization: { last4: '4081' } } }, apply_store_payment: 'applied' };
    await event('charge.success', { reference: 'wmtstore_1' });
    expect(names()).toEqual(['record_webhook_event', 'paystack/transaction/verify/wmtstore_1', 'apply_store_payment', 'mark_webhook_event']);
    expect(JSON.stringify(calls[2]!.body), 'no card or customer details').not.toMatch(/4081|buyer@/);
  });

  it('a membership still goes the way it did', async () => {
    answers = { 'paystack/transaction/verify': { status: true, data: { status: 'success' } }, apply_payment_success: 'applied' };
    await event('charge.success', { reference: 'wmt_abc' });
    expect(names()).toContain('apply_payment_success');
    expect(names()).not.toContain('apply_store_payment');
  });

  it('a refund and a lost dispute count once Paystack shows the money gone, and an open one leaves a note', async () => {
    answers = { 'paystack/transaction/verify': { status: true, data: { status: 'reversed' } } };
    await event('refund.processed', { transaction_reference: 'wmtstore_1' });
    expect(calls.find((c) => c.url === 'apply_store_reversal')?.body).toEqual({ p_reference: 'wmtstore_1', p_kind: 'refund' });
    calls = []; answers = { 'paystack/transaction/verify': { status: true, data: { status: 'success' } } };
    await event('refund.processed', { transaction_reference: 'wmtstore_1' });
    expect(names(), 'a part refund').not.toContain('apply_store_reversal');
    calls = [];
    await event('charge.dispute.create', { transaction: { reference: 'wmtstore_1' }, status: 'awaiting' });
    expect(calls.find((c) => c.url === 'note_store_dispute')?.body).toEqual({ p_reference: 'wmtstore_1', p_note: 'awaiting' });
    calls = [];
    await event('charge.dispute.resolve', { transaction: { reference: 'wmtstore_1' }, resolution: 'declined' });
    expect(calls.find((c) => c.url === 'note_store_dispute')?.body).toEqual({ p_reference: 'wmtstore_1', p_note: 'resolved: declined' });
  });
});

describe('G-05b: the sweep and the nightly check', () => {
  it('asks about unpaid orders, applies the paid ones, then lets go of the rest', async () => {
    answers = { claim_store_orders: [{ reference: 'wmtstore_1' }, { reference: 'wmtstore_2' }], apply_store_payment: 'applied', tidy_store_orders: 1,
      'paystack/transaction/verify/wmtstore_1': { status: true, data: { status: 'success' } }, 'paystack/transaction/verify/wmtstore_2': { status: true, data: { status: 'abandoned' } } };
    expect(await sweepStore(env, 3)).toEqual({ asked: 2, paid: 1, released: 1 });
    expect(names().at(-1)).toBe('tidy_store_orders');
  });

  it('fits beside the memberships’ sweep in one run, or waits', async () => {
    for (const size of ['1', '20', '23', '24']) {
      const room = storeRoom({ ...env, SWEEP_BATCH_SIZE: size });
      if (room) expect(2 + 2 * Number(size) + 2 + 2 * room).toBeLessThanOrEqual(50);
    }
    expect([storeRoom(env), storeRoom({ ...env, SWEEP_BATCH_SIZE: '24' })]).toEqual([3, 0]);
    expect(await sweepStore(env, 0)).toEqual({ asked: 0, paid: 0, released: 0 });
    expect(calls).toEqual([]);
  });

  it('keeps store payments out of the memberships’ report, and looks into ones with no order', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    answers = { 'paystack/transaction/verify': { status: true, data: { status: 'success' } }, 'paystack/transaction': { data: [{ reference: 'wmt_a', status: 'success' }, { reference: 'wmtstore_1', status: 'success' }, { reference: 'wmtstore_2', status: 'failed' }] },
      store_payments_missing: ['wmtstore_1'], apply_store_payment: 'unknown', reconcile_payments: { ok: true, missing_in_wmt: [], missing_in_paystack: [], amount_mismatch: [] } };
    await reconcile(env);
    expect(calls.find((c) => c.url === 'store_payments_missing')?.body).toEqual({ p_references: ['wmtstore_1'] });
    expect((calls.find((c) => c.url === 'reconcile_payments')?.body.p_paystack as unknown[]).length).toBe(1);
    expect(warn.mock.calls[0]![0]).toContain('1 paid at Paystack with no paid order here');
    warn.mockRestore();
    expect(await storeMissing(env, [])).toBe(0);
  });
});
