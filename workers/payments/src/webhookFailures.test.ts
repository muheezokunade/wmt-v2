// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handle, hmacSha512Hex, process, retryDue, sweepPending, type Env } from './handler';
import worker from './index';

// What happens around Paystack's messages when something fails: a paid member must never be left unpaid without anything
// trying again, and nothing may be taken off a payment on a message's word alone.
const APP = 'https://app.example.test';
const ENV: Env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'service', PAYSTACK_SECRET_KEY: 'sk_test_mock', ALLOWED_ORIGINS: APP };
const REF = 'wmt_0123456789abcdef0123456789abcdef';
const STORE = 'wmtstore_0123456789abcdef0123456789abcdef';
const REFUND = 'wmt_refund_0123456789abcdef0123456789abcdef';
const PAID = { event: 'charge.success', data: { reference: REF, id: 41 } };

type Call = { name: string; args: Record<string, unknown> };
/** The database and Paystack: each answers as told, else as if all is well. */
function fakes(answers: Record<string, (args: Record<string, unknown>, url: string) => Response> = {}) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    const args = JSON.parse(init?.body ?? '{}') as Record<string, unknown>;
    const name = url.includes('/transaction/verify/') ? 'paystack' : url.includes('/rest/v1/payments?') ? 'payments' : (url.split('/').pop() ?? '');
    calls.push({ name, args });
    if (answers[name]) return answers[name](args, url);
    if (name === 'paystack') return Response.json({ status: true, data: { status: 'success', reference: decodeURIComponent(url.split('/').pop() ?? '') } });
    if (name === 'record_webhook_event') return Response.json([{ id: args.p_key, is_new: true, process: true }]);
    if (['mark_webhook_event', 'payment_queue_age', 'record_admin_refund_update'].includes(name)) return new Response(null, { status: 204 });
    return Response.json('applied');
  }));
  const names = () => calls.map((c) => c.name);
  return { calls, names, argsOf: (name: string) => calls.find((c) => c.name === name)?.args, resultKept: () => calls.filter((c) => c.name === 'mark_webhook_event').at(-1)?.args.p_result };
}
const down = () => new Response('{"message":"the database is busy"}', { status: 500 });
const broken = (): never => { throw new TypeError('network'); };

async function signed(raw: string) {
  return new Request('https://payments.example.test/v1/paystack/webhook', {
    method: 'POST', body: raw, headers: { 'x-paystack-signature': await hmacSha512Hex(ENV.PAYSTACK_SECRET_KEY, raw) },
  });
}

beforeEach(() => { for (const level of ['log', 'error', 'warn'] as const) vi.spyOn(console, level).mockImplementation(() => undefined); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('a message from Paystack that something goes wrong with', () => {
  it('is answered 500 when it could not be stored, so Paystack sends it again', async () => {
    const { names } = fakes({ record_webhook_event: down });
    const waitUntil = vi.fn();
    const response = await worker.fetch(await signed(JSON.stringify(PAID)), ENV, { waitUntil });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'server_error' });
    expect(waitUntil).not.toHaveBeenCalled();
    expect(names()).toEqual(['record_webhook_event']);
  });

  it('is refused, and not stored, when it is signed but unreadable', async () => {
    const { calls } = fakes();
    expect((await handle(await signed('{"event":'), ENV, { later: vi.fn() })).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it.each([
    ['the database refuses it', { apply_payment_success: down }, /^apply_payment_success: HTTP 500/],
    ['Paystack cannot be reached', { paystack: broken }, /^network$/],
    ['Paystack says it has no such payment', { paystack: () => Response.json({ status: false }) }, /^verify_failed$/],
    ['Paystack answers with nothing in it', { paystack: () => Response.json({ status: true }) }, /^verify_failed$/],
  ])('a payment is kept to try again when %s, and the retry applies it', async (_, answers, kept) => {
    const first = fakes(answers);
    await process(ENV, 'e1', PAID.event, PAID.data);
    // Anything but a final result is tried again (private.webhook_final).
    expect(first.resultKept()).toMatch(kept);
    if ('paystack' in answers) expect(first.names()).not.toContain('apply_payment_success');

    const again = fakes({ due_webhook_retries: () => Response.json([{ id: 'e1', event: PAID.event, payload: PAID }]) });
    expect(await retryDue(ENV)).toEqual(['applied']);
    expect(again.argsOf('apply_payment_success')).toMatchObject({ p_reference: REF });
  });

  it('one payment that still fails does not hold up the next one waiting', async () => {
    fakes({
      due_webhook_retries: () => Response.json([{ id: 'a', event: 'charge.success', payload: { data: { reference: 'wmt_first' } } }, { id: 'b', event: PAID.event, payload: PAID }]),
      apply_payment_success: (args) => (args.p_reference === 'wmt_first' ? down() : Response.json('applied')),
    });
    const results = await retryDue(ENV);
    expect(results[0]).toMatch(/HTTP 500/);
    expect(results[1]).toBe('applied');
  });

  it('a retry with nothing due, or with an empty message, asks Paystack for nothing', async () => {
    const none = fakes({ due_webhook_retries: () => new Response(null, { status: 204 }) });
    expect(await retryDue(ENV)).toEqual([]);
    expect(none.names()).not.toContain('paystack');
    const empty = fakes({ due_webhook_retries: () => Response.json([{ id: 'a', event: 'charge.success', payload: {} }]) });
    expect(await retryDue(ENV)).toEqual(['ignored']);
    expect(empty.names()).not.toContain('paystack');
  });

  it('two refunds of one payment are two messages, not a replay', async () => {
    const { calls } = fakes({ paystack: () => Response.json({ status: true, data: { status: 'reversed' } }) });
    const work: Array<Promise<unknown>> = [];
    for (const id of [1, 2]) await handle(await signed(JSON.stringify({ event: 'refund.processed', data: { id, transaction_reference: REF, amount: 250000 } })), ENV, { later: (w) => work.push(w) });
    expect(await Promise.all(work)).toEqual(['applied', 'applied']);
    expect(calls.filter((c) => c.name === 'record_webhook_event').map((c) => c.args.p_key)).toEqual([`refund.processed:${REF}:1`, `refund.processed:${REF}:2`]);
  });
});

describe('the every-minute check for paid but unconfirmed payments', () => {
  const waiting = () => Response.json([{ reference: 'wmt_unreachable' }, { reference: 'wmt_refused' }, { reference: REF }]);
  it('goes on to the next payment when Paystack or the database fails for one, and counts only what was applied', async () => {
    const { calls } = fakes({
      claim_pending_payments: waiting,
      paystack: (_, url) => (url.endsWith('wmt_unreachable') ? broken() : Response.json({ status: true, data: { status: 'success' } })),
      apply_payment_success: (args) => (args.p_reference === 'wmt_refused' ? down() : Response.json('applied')),
    });
    expect(await sweepPending(ENV)).toBe(1);
    expect(calls.filter((c) => c.name === 'apply_payment_success').map((c) => c.args.p_reference)).toEqual(['wmt_refused', REF]);
  });
});

describe('back from Paystack, when the database fails', () => {
  const ask = () => worker.fetch(new Request(`https://payments.example.test/v1/payments/verify?reference=${REF}`, {
    method: 'POST', headers: { Origin: APP, Authorization: 'Bearer token' } }), ENV, { waitUntil: vi.fn() });
  const user = () => Response.json({ id: 'member', email: 'member@example.test' });
  const mine = () => Response.json([{ user_id: 'member', status: 'pending' }]);

  it.each([
    ['the payment cannot be read', { payments: down }, false],
    ['it cannot be applied', { payments: mine, apply_payment_success: down }, true],
  ])('the app hears 502, never that it is paid, when %s', async (_, answers, asked) => {
    const { names } = fakes({ user, ...answers });
    const response = await ask();
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: 'database_error' });
    expect(names().includes('paystack')).toBe(asked);
  });

  it('an unexpected failure is still an answer the app can read', async () => {
    fakes({ user, payments: () => new Response('not json') });
    const response = await ask();
    expect(response.status).toBe(500);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(APP);
    expect(await response.json()).toEqual({ error: 'server_error' });
  });
});

describe('refunds and disputes that something goes wrong with', () => {
  it.each(['refund.processed', 'charge.dispute.resolve', 'charge.dispute.create'])('%s naming no payment touches none', async (event) => {
    const { names } = fakes();
    expect(await process(ENV, 'e1', event, { id: 7, resolution: 'merchant-accepted' })).toBe('unknown');
    expect(names()).toEqual(['mark_webhook_event']);
  });

  it('a lost dispute is taken off only once Paystack shows the money gone', async () => {
    const { names, resultKept } = fakes();
    await process(ENV, 'e1', 'charge.dispute.resolve', { id: 7, resolution: 'merchant-accepted', transaction: { reference: REF } });
    expect(resultKept()).toBe('not_reversed');
    expect(names()).not.toContain('apply_payment_reversal');
  });

  it('a refund the database could not record is kept to try again', async () => {
    const { resultKept } = fakes({ paystack: () => Response.json({ status: true, data: { status: 'reversed' } }), apply_payment_reversal: down });
    await process(ENV, 'e1', 'refund.processed', { id: 9, transaction_reference: REF, amount: 500000 });
    expect(resultKept()).toMatch(/^apply_payment_reversal: HTTP 500/);
  });

  it('a failed refund is matched by our own reference, else by Paystack\'s number, and not at all without one', async () => {
    let f = fakes();
    expect(await process(ENV, 'e1', 'refund.failed', { id: 9, refund_reference: REFUND })).toBe('applied');
    expect(f.argsOf('record_admin_refund_update')).toEqual({ p_request: REFUND, p_provider_id: 9, p_state: 'failed' });
    f = fakes();
    await process(ENV, 'e2', 'refund.failed', { id: 9, refund_reference: 'made-in-the-dashboard' });
    expect(f.argsOf('record_admin_refund_update')).toEqual({ p_request: null, p_provider_id: 9, p_state: 'failed' });
    f = fakes();
    expect(await process(ENV, 'e3', 'refund.failed', { refund_reference: REFUND })).toBe('ignored');
    expect(f.names()).toEqual(['mark_webhook_event']);
  });

  it('a store order\'s refund and disputes never reach the membership payments', async () => {
    const f = fakes({ paystack: () => Response.json({ status: true, data: { status: 'reversed' } }) });
    await process(ENV, 'e1', 'refund.processed', { id: 9, transaction_reference: STORE });
    await process(ENV, 'e2', 'charge.dispute.create', { id: 7, status: 'awaiting-merchant-feedback', transaction: { reference: STORE } });
    await process(ENV, 'e3', 'charge.dispute.resolve', { id: 7, resolution: 'declined', transaction: { reference: STORE } });
    expect(f.names()).not.toContain('apply_payment_reversal');
    expect(f.names()).not.toContain('record_payment_dispute');
    expect(f.calls.filter((c) => c.name === 'note_store_dispute').map((c) => c.args)).toEqual([
      { p_reference: STORE, p_note: 'awaiting-merchant-feedback' }, { p_reference: STORE, p_note: 'resolved: declined' }]);
  });
});
