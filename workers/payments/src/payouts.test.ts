// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handle, process, type Env } from './handler';

// MT-03: a pretend Paystack and a pretend database. Nothing here leaves the machine.
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const env: Env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_KEY: 'mock-service', PAYSTACK_SECRET_KEY: 'sk_test_mock', ALLOWED_ORIGINS: 'https://app.example.test' };
const user = '00000000-0000-0000-0000-000000000003';
const space = '00000000-0000-0000-0000-000000000001';
const payout = '00000000-0000-0000-0000-000000000002';
const reference = 'wmt_pay_' + 'a'.repeat(32);
const claim = { reference, amount_kobo: 865000, currency: 'NGN', recipient: 'RCP_testaccount', again: false };
// Shaped like Supabase's token; the signature part is a placeholder, never a real key.
const token = (aal: string) => [{ alg: 'HS256' }, { sub: user, aal }].map((part) => btoa(JSON.stringify(part)).replace(/=+$/, '')).join('.') + '.placeholder';
const post = (path: string, body: unknown, aal = 'aal2') => new Request('https://worker.example.test' + path, {
  method: 'POST', headers: { Origin: 'https://app.example.test', Authorization: 'Bearer ' + token(aal), 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
const ok = (data: unknown) => Response.json({ status: true, message: 'ok', data });
const no = (status: number, message: string) => Response.json({ status: false, message }, { status });

type Call = { path: string; body: Record<string, unknown> | null };
/** Answers each address from a list in turn; the last answer repeats. */
function stub(answers: Record<string, Array<() => Response | Promise<Response>>>) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace('https://api.paystack.co', 'paystack').replace('https://db.example.test/rest/v1/rpc/', 'db/').replace('https://db.example.test', '');
    calls.push({ path, body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null });
    if (path === '/auth/v1/user') return Response.json({ id: user, email: 'x@example.test' });
    const key = Object.keys(answers).find((name) => path.startsWith(name));
    const list = key ? answers[key]! : [];
    if (!list.length) throw new Error('unexpected request: ' + path);
    return (list.length > 1 ? list.shift()! : list[0]!)();
  }));
  return { calls, to: (path: string) => calls.filter((c) => c.path === path) };
}
const send = (aal?: string) => handle(post('/v1/payouts/send', { payout }, aal), env, { later: vi.fn() });
const transfer = (status: string, extra = {}) => ok({ reference, amount: 865000, currency: 'NGN', status, transfer_code: 'TRF_1', ...extra });
const down = () => { throw new TypeError('network'); };

describe('sending a payout', () => {
  it('marks it as being sent, starts one transfer, and records what Paystack says', async () => {
    const order: string[] = [];
    const s = stub({
      'db/claim_payout': [() => { order.push('claim'); return Response.json(claim); }],
      'paystack/transfer/verify/': [() => transfer('success')],
      'paystack/transfer': [() => { order.push('transfer'); return transfer('pending'); }],
      'db/record_payout_result': [() => Response.json('applied')],
    });
    const response = await send();
    expect([response.status, await response.json()]).toEqual([202, { status: 'settled' }]);
    expect(order).toEqual(['claim', 'transfer']);
    expect(s.to('db/claim_payout')[0]!.body).toEqual({ p_payout: payout, p_actor: user });
    expect(s.to('paystack/transfer').map((c) => c.body)).toEqual([{ source: 'balance', amount: 865000, currency: 'NGN', recipient: 'RCP_testaccount', reference, reason: 'WMT payout' }]);
    expect(s.to('db/record_payout_result')[0]!.body).toMatchObject({ p_reference: reference, p_status: 'success', p_amount_kobo: 865000 });
  });

  it('after a timeout it stays "sending", and sending again looks it up instead of paying twice', async () => {
    let s = stub({ 'db/claim_payout': [() => Response.json(claim)], 'paystack/transfer': [down] });
    expect(await (await send()).json()).toEqual({ status: 'sending' });
    expect(s.to('db/record_payout_result')).toHaveLength(0);
    s = stub({ 'db/claim_payout': [() => Response.json({ ...claim, again: true })], 'paystack/transfer/verify/': [() => transfer('success')], 'db/record_payout_result': [() => Response.json('applied')] });
    expect(await (await send()).json()).toEqual({ status: 'settled' });
    expect(s.to('paystack/transfer')).toHaveLength(0);
  });

  it('if Paystack can’t say whether it exists, nothing is started', async () => {
    const s = stub({ 'db/claim_payout': [() => Response.json({ ...claim, again: true })], 'paystack/transfer/verify/': [() => no(500, 'Server error')] });
    expect(await (await send()).json()).toEqual({ status: 'sending' });
    expect(s.to('paystack/transfer')).toHaveLength(0);
  });

  it('starts it, with the same reference, only when Paystack has never heard of it', async () => {
    const s = stub({
      'db/claim_payout': [() => Response.json({ ...claim, again: true })],
      'paystack/transfer/verify/': [() => no(404, 'Transfer not found'), () => transfer('pending')],
      'paystack/transfer': [() => transfer('pending')], 'db/record_payout_result': [() => Response.json('waiting')],
    });
    expect(await (await send()).json()).toEqual({ status: 'sending' });
    expect(s.to('paystack/transfer').map((c) => c.body!.reference)).toEqual([reference]);
  });

  it('a refusal puts the money back to owed, once Paystack confirms there is no transfer', async () => {
    const s = stub({
      'db/claim_payout': [() => Response.json(claim)], 'paystack/transfer/verify/': [() => no(404, 'Transfer not found')],
      'paystack/transfer': [() => no(400, 'Your balance is not enough to fulfil this request')], 'db/record_payout_result': [() => Response.json('applied')],
    });
    const response = await send();
    expect([response.status, await response.json()]).toEqual([409, { error: 'transfer_refused' }]);
    expect(s.to('db/record_payout_result')[0]!.body).toMatchObject({ p_status: 'failed', p_amount_kobo: 865000 });
  });

  it.each([[400, 'Transfer reference already exists'], [503, 'Service unavailable'], [429, 'Please provide a unique reference']])('%i "%s" never marks it failed', async (status, message) => {
    const s = stub({
      'db/claim_payout': [() => Response.json(claim)], 'paystack/transfer/verify/': [() => transfer('pending')],
      'paystack/transfer': [() => no(status, message)], 'db/record_payout_result': [() => Response.json('waiting')],
    });
    expect(await (await send()).json()).toEqual({ status: 'sending' });
    expect(s.to('db/record_payout_result').every((c) => c.body!.p_status !== 'failed')).toBe(true);
  });

  it('ignores an answer about another transfer', async () => {
    const s = stub({ 'db/claim_payout': [() => Response.json({ ...claim, again: true })], 'paystack/transfer/verify/': [() => ok({ reference: 'wmt_pay_' + 'b'.repeat(32), amount: 865000, status: 'success' })] });
    expect(await (await send()).json()).toEqual({ status: 'sending' });
    expect(s.to('db/record_payout_result')).toHaveLength(0);
  });

  it.each([['not_allowed', 403], ['payouts_off', 503], ['payout_not_approved', 409], ['account_too_new', 409], ['payout_changed', 409]])('says %s and never asks Paystack', async (reason, status) => {
    const s = stub({ 'db/claim_payout': [() => Response.json({ code: 'P0001', message: reason }, { status: 400 })] });
    const response = await send();
    expect([response.status, await response.json()]).toEqual([status, { error: reason }]);
    expect(s.calls.some((c) => c.path.startsWith('paystack'))).toBe(false);
  });
});

describe('who and where', () => {
  it('refuses a live key before anything else', async () => {
    const s = stub({});
    const response = await handle(post('/v1/payouts/send', { payout }), { ...env, PAYSTACK_SECRET_KEY: 'mock-not-test' }, { later: vi.fn() });
    expect([response.status, await response.json()]).toEqual([503, { error: 'test_mode_only' }]);
    expect(s.calls).toHaveLength(0);
  });

  it('needs the second step and an allowed origin', async () => {
    const s = stub({});
    expect((await send('aal1')).status).toBe(403);
    expect(s.calls.map((c) => c.path)).toEqual(['/auth/v1/user']);
    expect((await handle(new Request('https://worker.example.test/v1/payouts/send', { method: 'POST', headers: { Origin: 'https://evil.example.test' } }), env, { later: vi.fn() })).status).toBe(403);
  });
});

describe('the bank account', () => {
  const save = (body: object) => handle(post('/v1/payouts/account', { space, bank_code: '058', account_number: '0123456789', ...body }), env, { later: vi.fn() });

  it('keeps only the last four digits, under the name the bank gives', async () => {
    const said: string[] = [];
    for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation((...a: unknown[]) => { said.push(a.join(' ')); });
    const s = stub({
      'db/check_payout_account': [() => new Response(null, { status: 204 })],
      'paystack/bank/resolve': [() => ok({ account_name: 'AMINA BELLO' })],
      'paystack/transferrecipient': [() => ok({ recipient_code: 'RCP_testaccount', details: { bank_name: 'Test Bank' } })],
      'db/save_payout_account': [() => Response.json('2027-03-11T12:00:00Z')],
    });
    const response = await save({});
    const answer = await response.text();
    expect(JSON.parse(answer)).toEqual({ account_name: 'AMINA BELLO', last4: '6789', usable_from: '2027-03-11T12:00:00Z' });
    expect(s.to('db/save_payout_account')[0]!.body).toEqual({ p_space: space, p_actor: user, p_bank_name: 'Test Bank', p_account_name: 'AMINA BELLO', p_last4: '6789', p_recipient: 'RCP_testaccount' });
    expect(answer + said.join() + JSON.stringify(s.calls.filter((c) => c.path.startsWith('db/')))).not.toContain('0123456789');
  });

  it('refuses a malformed number, and one the bank doesn’t know, without saving', async () => {
    let s = stub({});
    expect((await save({ account_number: '12345' })).status).toBe(400);
    expect(s.calls.map((c) => c.path)).toEqual(['/auth/v1/user']);
    s = stub({ 'db/check_payout_account': [() => new Response(null, { status: 204 })], 'paystack/bank/resolve': [() => no(422, 'Could not resolve account name')] });
    const response = await save({});
    expect([response.status, await response.json()]).toEqual([422, { error: 'account_not_found' }]);
    expect(s.to('db/save_payout_account')).toHaveLength(0);
  });

  it.each([['not_allowed', 403], ['payouts_off', 503], ['payout_open', 409]])('says %s before Paystack hears of it', async (reason, status) => {
    const s = stub({ 'db/check_payout_account': [() => Response.json({ code: 'P0001', message: reason }, { status: 400 })] });
    const response = await save({});
    expect([response.status, await response.json()]).toEqual([status, { error: reason }]);
    expect(s.calls.map((c) => c.path)).toEqual(['/auth/v1/user', 'db/check_payout_account']);
    expect(s.to('db/check_payout_account')[0]!.body).toEqual({ p_space: space, p_actor: user });
  });

  it('asks nobody when the database can’t answer', async () => {
    const s = stub({ 'db/check_payout_account': [() => new Response('', { status: 503 })] });
    expect((await save({})).status).toBe(502);
    expect(s.calls.some((c) => c.path.startsWith('paystack'))).toBe(false);
  });
});

it('a transfer webhook is only a reason to look: its own status is not believed', async () => {
  const s = stub({ 'paystack/transfer/verify/': [() => transfer('failed', { reason: 'Account closed' })], 'db/record_payout_result': [() => Response.json('applied')], 'db/mark_webhook_event': [() => Response.json(null)] });
  expect(await process(env, 'e1', 'transfer.success', { reference, amount: 1 })).toBe('applied');
  expect(s.to('db/record_payout_result')[0]!.body).toMatchObject({ p_status: 'failed', p_amount_kobo: 865000, p_detail: 'Account closed' });
  expect(await process(env, 'e2', 'transfer.success', { reference: 'someone-elses' })).toBe('ignored');
});
