import assert from 'node:assert/strict';
import test from 'node:test';
import { charge, preflight } from './paystack-test-payment.mjs';

const url = 'https://wmt-payments-staging.example.workers.dev/v1/paystack/webhook';
const fixture = {
  email: 'wmt-staging-pay03@example.test',
  reference: 'wmt_' + 'a'.repeat(32),
  amount_kobo: 500_000,
  currency: 'NGN',
};
const env = {
  PROJECT_REF: 'ymyijyrbcnudogecvacd',
  GITHUB_RUN_ATTEMPT: '1',
  PAYSTACK_SECRET_KEY: 'sk_test_' + '0'.repeat(40),
  STAGING_WORKERS_SUBDOMAIN: 'example',
  CONFIRMED_TEST_WEBHOOK_URL: url,
  PAYMENT_FIXTURE: JSON.stringify(fixture),
};

test('accepts only the exact staging URL', () => {
  assert.equal(preflight(env), url);
  for (const override of [
    { PROJECT_REF: 'other-project' }, { GITHUB_RUN_ATTEMPT: '2' }, { PAYSTACK_SECRET_KEY: '' },
    { PAYSTACK_SECRET_KEY: ['sk', 'live', 'synthetic-only'].join('_') }, { CONFIRMED_TEST_WEBHOOK_URL: '' },
    { CONFIRMED_TEST_WEBHOOK_URL: url.replace('staging', 'production') }, { CONFIRMED_TEST_WEBHOOK_URL: url + '?x=1' },
  ]) assert.throws(() => preflight({ ...env, ...override }));
});

test('refuses non-synthetic addresses, unknown references, wrong amounts and currencies before any request', async () => {
  for (const override of [
    { email: 'member@example.com' }, { reference: 'unauthorized' },
    { amount_kobo: 1_000_001 }, { currency: 'USD' },
  ]) {
    let calls = 0;
    await assert.rejects(charge({ ...env, PAYMENT_FIXTURE: JSON.stringify({ ...fixture, ...override }) }, () => { calls++; }));
    assert.equal(calls, 0);
  }
});

test('one provider request returns only safe correlation fields', async () => {
  let calls = 0;
  const result = await charge(env, async (endpoint, options) => {
    calls++;
    assert.equal(endpoint, 'https://api.paystack.co/charge');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(JSON.parse(options.body).reference, fixture.reference);
    return Response.json({ status: true, data: { domain: 'test', status: 'success', id: 42,
      reference: fixture.reference, amount: 500_000, authorization: 'not for logs' } });
  });
  assert.equal(calls, 1);
  assert.deepEqual(result, { transaction_id: 42, reference: fixture.reference, webhook: url });
});

test('never retries a declined, unexpected or uncertain response', async () => {
  for (const respond of [
    () => Response.json({ status: false }, { status: 400 }),
    () => Response.json({ status: true, data: { domain: 'live', status: 'success', reference: fixture.reference } }),
    () => { throw new Error('do not expose upstream error'); },
  ]) {
    let calls = 0;
    await assert.rejects(charge(env, async () => { calls++; return respond(); }), /do not rerun/i);
    assert.equal(calls, 1);
  }
});
