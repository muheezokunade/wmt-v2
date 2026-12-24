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
// A token shaped like Supabase's: only its claims matter here, because the mocked Auth answers for it.
// Made at run time; the signature part is a placeholder, never a real key.
const tokenWith = (claims: Record<string, unknown>) =>
  ['{"alg":"HS256","typ":"JWT"}', JSON.stringify({ sub: actor, role: 'authenticated', ...claims })]
    .map((part) => btoa(part).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')).join('.') + '.placeholder';
const request = (token = tokenWith({ aal: 'aal2' })) => new Request('https://worker.example.test/v1/admin/refunds', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + token, Origin: 'https://app.example.test', 'Content-Type': 'application/json' },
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

it('F-10: refuses a refund from an admin who has not passed the second step (aal1), before any database or Paystack call', async () => {
  const fetcher = vi.fn(async (url: string) => {
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: actor });
    throw new Error('unexpected request: ' + url);
  });
  vi.stubGlobal('fetch', fetcher);
  for (const token of [tokenWith({ aal: 'aal1' }), tokenWith({}), 'not-a-token']) {
    const response = await handle(request(token), env, { later: vi.fn() });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'second_step_required' });
  }
  expect(fetcher.mock.calls.map(([url]) => url).every((url) => String(url).endsWith('/auth/v1/user'))).toBe(true);
});

it('F-10: refuses a token whose subject is not the user Auth checked', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: actor });
    throw new Error('unexpected request: ' + url);
  }));
  const response = await handle(request(tokenWith({ aal: 'aal2', sub: '00000000-0000-0000-0000-000000000009' })), env, { later: vi.fn() });
  expect(response.status).toBe(403);
});

// REFUND-TESTS (Reviewer, #830, 24 Dec 13:11): the refusals, an answer lost on the way, and the same refund pressed twice.
// A made-up database and Paystack: `paystack` answers the refund call (null: no answer), `lookup` the search by reference.
type Fake = {
  reserve?: () => Response; paystack?: () => Response | null; lookup?: () => Response | null;
  verify?: () => Response; reversal?: string;
};
const reserved = (extra: Record<string, unknown> = {}) => Response.json({ request: reference, payment_reference: 'fixture-payment',
  payment_id: 42, amount: 500000, currency: 'NGN', provider_status: null, ...extra });
const refundAnswer = (extra: Record<string, unknown> = {}) => Response.json({ status: true, data: { id: 71, transaction: { id: 42 },
  domain: 'test', amount: 500000, currency: 'NGN', reference, status: 'pending', ...extra } });
function backend(fake: Fake = {}) {
  const calls: Array<{ url: string; body: unknown }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, body: init.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: actor });
    if (url.endsWith('/reserve_admin_refund')) return fake.reserve?.() ?? reserved();
    if (url === 'https://api.paystack.co/refund') {
      const answer = fake.paystack ? fake.paystack() : refundAnswer();
      if (!answer) throw new TypeError('network connection lost');
      return answer;
    }
    if (url.startsWith('https://api.paystack.co/refund?reference=')) {
      const answer = fake.lookup ? fake.lookup() : Response.json({ status: true, data: [] });
      if (!answer) throw new TypeError('network connection lost');
      return answer;
    }
    if (url.startsWith('https://api.paystack.co/transaction/verify/')) return fake.verify?.() ?? Response.json({ status: true, data: { status: 'reversed' } });
    if (url.endsWith('/apply_payment_reversal')) return Response.json(fake.reversal ?? 'applied');
    if (url.endsWith('/record_admin_refund_update')) return new Response(null, { status: 204 });
    throw new Error('unexpected request: ' + url);
  }));
  const named = (part: string) => calls.filter((c) => c.url.includes(part));
  return { calls, named };
}
const send = (body: unknown, headers: Record<string, string> = {}) => handle(new Request('https://worker.example.test/v1/admin/refunds', {
  method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { Authorization: 'Bearer ' + tokenWith({ aal: 'aal2' }), Origin: 'https://app.example.test', 'Content-Type': 'application/json', ...headers },
}), env, { later: vi.fn() });

it('REFUND-TESTS: refuses a page from another address, no sign-in, and a bad request, before the database or Paystack', async () => {
  const { calls } = backend();
  expect((await send({ space, payment, reason: 'Duplicate payment' }, { Origin: 'https://elsewhere.example.test' })).status).toBe(403);
  expect((await send({ space, payment, reason: 'Duplicate payment' }, { Authorization: '' })).status).toBe(401);
  for (const body of ['not json', { space: 'nope', payment, reason: 'Duplicate payment' }, { space, payment: 'nope', reason: 'Duplicate payment' },
    { space, payment, reason: '  a ' }, { space, payment, reason: 'x'.repeat(301) }, { space, payment }]) {
    const response = await send(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'invalid_refund_request' });
  }
  expect(calls).toHaveLength(0);
});

it('REFUND-TESTS: a signed-out or expired token is refused before the database', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/auth/v1/user')) return Response.json({ error_code: 'bad_jwt' }, { status: 401 });
    throw new Error('unexpected request: ' + url);
  }));
  expect((await send({ space, payment, reason: 'Duplicate payment' })).status).toBe(401);
});

it('REFUND-TESTS: the database\'s refusals become 403, 409 and 502, and Paystack is never asked', async () => {
  for (const [message, status] of [['not_allowed', 403], ['payment_not_refundable', 409], ['refund_reason_required', 502]] as const) {
    const { named } = backend({ reserve: () => Response.json({ message }, { status: 400 }) });
    const response = await send({ space, payment, reason: 'Duplicate payment' });
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: 'refund_unavailable' });
    expect(named('paystack.co')).toHaveLength(0);
  }
});

it('REFUND-TESTS: an answer lost on the way is found by its reference, and recorded once', async () => {
  const { named } = backend({ paystack: () => null, lookup: () => Response.json({ status: true, data: [
    { id: 70, transaction: 41, domain: 'test', amount: 100, currency: 'NGN', reference: 'wmt_refund_' + 'f'.repeat(32), status: 'processed' },
    { id: 71, transaction: 42, domain: 'test', amount: 500000, currency: 'NGN', reference, status: 'processing' }] }) });
  const response = await send({ space, payment, reason: 'Duplicate payment' });
  expect(await response.json()).toEqual({ status: 'processing' });
  expect(named('/refund?reference=' + reference)).toHaveLength(1);
  expect(named('/record_admin_refund_update').map((c) => c.body)).toEqual([{ p_request: reference, p_provider_id: 71, p_state: 'processing' }]);
});

it('REFUND-TESTS: Paystack answering with an error, then a search that finds nothing, records nothing and says so', async () => {
  for (const paystack of [() => Response.json({ status: false, message: 'Transaction has been fully reversed' }, { status: 400 }), () => null]) {
    const { named } = backend({ paystack, lookup: () => Response.json({ status: true, data: [] }) });
    const response = await send({ space, payment, reason: 'Duplicate payment' });
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: 'provider_confirmation_unavailable' });
    expect(named('/record_admin_refund_update')).toHaveLength(0);
  }
  // The search lost too: still nothing recorded, and the same reference is used next time (the database keeps it).
  const { named } = backend({ paystack: () => null, lookup: () => null });
  expect((await send({ space, payment, reason: 'Duplicate payment' })).status).toBe(502);
  expect(named('/record_admin_refund_update')).toHaveLength(0);
});

it('REFUND-TESTS: an answer that doesn\'t match what was asked (live, another payment, amount, currency, reference or state) is not trusted', async () => {
  for (const wrong of [{ domain: 'live' }, { transaction: { id: 43 } }, { amount: 400000 }, { currency: 'USD' },
    { reference: 'wmt_refund_' + 'e'.repeat(32) }, { status: 'refunded-somehow' }, { id: '71' }]) {
    const { named } = backend({ paystack: () => refundAnswer(wrong) });
    const response = await send({ space, payment, reason: 'Duplicate payment' });
    expect(response.status, JSON.stringify(wrong)).toBe(502);
    expect(named('/record_admin_refund_update')).toHaveLength(0);
    expect(named('/apply_payment_reversal')).toHaveLength(0);
  }
});

it('REFUND-TESTS: the same refund pressed twice: the second asks Paystack with the same reference, or not at all once it\'s known', async () => {
  // Both presses reach Paystack before either is recorded: the same reference both times, so Paystack can't make two.
  const first = backend();
  await send({ space, payment, reason: 'Duplicate payment' });
  await send({ space, payment, reason: 'Duplicate payment' });
  expect(first.named('api.paystack.co/refund').map((c) => (c.body as { reference: string }).reference)).toEqual([reference, reference]);
  // Paystack refusing the second (it already has one for that payment): found by the reference, recorded as the same refund.
  let made = false;
  const second = backend({ paystack: () => (made ? Response.json({ status: false, message: 'Duplicate refund' }, { status: 400 }) : (made = true, refundAnswer())),
    lookup: () => Response.json({ status: true, data: [{ id: 71, transaction: 42, domain: 'test', amount: 500000, currency: 'NGN', reference, status: 'pending' }] }) });
  const answers = await Promise.all([send({ space, payment, reason: 'Duplicate payment' }), send({ space, payment, reason: 'Duplicate payment' })]);
  expect(await Promise.all(answers.map((r) => r.json()))).toEqual([{ status: 'pending' }, { status: 'pending' }]);
  expect(second.named('/record_admin_refund_update').map((c) => (c.body as { p_provider_id: number }).p_provider_id)).toEqual([71, 71]);
  // Once the database knows Paystack's answer, a press goes no further than the database.
  const third = backend({ reserve: () => reserved({ provider_status: 'processing' }) });
  const response = await send({ space, payment, reason: 'Duplicate payment' });
  expect(await response.json()).toEqual({ status: 'processing' });
  expect(third.named('paystack.co')).toHaveLength(0);
});

it('REFUND-TESTS: processed at once: reversed after a check with Paystack, or left as processing for the webhook', async () => {
  const done = backend({ paystack: () => refundAnswer({ status: 'processed' }) });
  expect(await (await send({ space, payment, reason: 'Duplicate payment' })).json()).toEqual({ status: 'processed' });
  expect(done.named('/apply_payment_reversal').map((c) => c.body)).toEqual([{ p_reference: 'fixture-payment', p_kind: 'refund', p_amount_kobo: 500000, p_refund_id: 71 }]);
  expect(done.named('/record_admin_refund_update')).toHaveLength(0);
  // Paystack's own record doesn't say reversed yet: nothing is reversed here, and the refund waits as processing.
  const early = backend({ paystack: () => refundAnswer({ status: 'processed' }), verify: () => Response.json({ status: true, data: { status: 'success' } }) });
  expect(await (await send({ space, payment, reason: 'Duplicate payment' })).json()).toEqual({ status: 'processing' });
  expect(early.named('/apply_payment_reversal')).toHaveLength(0);
  expect(early.named('/record_admin_refund_update').map((c) => (c.body as { p_state: string }).p_state)).toEqual(['processing']);
});
