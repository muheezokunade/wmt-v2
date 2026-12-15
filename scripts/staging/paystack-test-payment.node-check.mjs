import { generateKeyPairSync, privateDecrypt } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { initialize, preflight, proveOldReferenceAbsent, sealCheckout } from './paystack-test-payment.mjs';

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
  PREVIOUS_PAYMENT_REFERENCE: fixture.reference,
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
    await assert.rejects(initialize({ ...env, PAYMENT_FIXTURE: JSON.stringify({ ...fixture, ...override }) }, () => { calls++; }));
    assert.equal(calls, 0);
  }
});

test('checks the prior reference with GET and fails closed except for explicit absence', async () => {
  let calls = 0;
  await proveOldReferenceAbsent(env, async (endpoint, options) => {
    calls++;
    assert.equal(endpoint, 'https://api.paystack.co/transaction/verify/' + env.PREVIOUS_PAYMENT_REFERENCE);
    assert.equal(options.method, 'GET');
    return Response.json({ status: false, message: 'Transaction reference not found' }, { status: 404 });
  });
  assert.equal(calls, 1);
  for (const response of [
    Response.json({ status: false, message: 'Invalid key' }, { status: 400 }),
    Response.json({ status: true, data: { domain: 'test', status: 'abandoned' } }),
    Response.json({ status: false, message: 'Transaction reference not found' }, { status: 429 }),
  ]) await assert.rejects(proveOldReferenceAbsent(env, async () => response), /do not initialize/i);
});

test('one initialization sends no card details and returns only the validated hosted URL and reference', async () => {
  let calls = 0;
  const checkout = 'https://checkout.paystack.com/examplefixture';
  const result = await initialize(env, async (endpoint, options) => {
    calls++;
    assert.equal(endpoint, 'https://api.paystack.co/transaction/initialize');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    const payload = JSON.parse(options.body);
    assert.deepEqual(payload, { email: fixture.email.replace('@example.test', '@example.com'), reference: fixture.reference, amount: '500000',
      currency: 'NGN', channels: ['card'],
      callback_url: 'https://wmt-payments-staging.example.workers.dev/v1/paystack/test-checkout-return' });
    return Response.json({ status: true, data: { reference: fixture.reference, authorization_url: checkout,
      access_code: 'not for logs' } });
  });
  assert.equal(calls, 1);
  assert.deepEqual(result, { authorization_url: checkout, reference: fixture.reference });
});

test('never retries a declined, unexpected or uncertain response', async () => {
  for (const respond of [
    () => Response.json({ status: false }, { status: 400 }),
    () => Response.json({ status: true, data: { domain: 'live', reference: fixture.reference,
      authorization_url: 'https://checkout.paystack.com/examplefixture' } }),
    () => Response.json({ status: true, data: { reference: fixture.reference,
      authorization_url: 'https://checkout.paystack.com.example.org/fake' } }),
    () => { throw new Error('do not expose upstream error'); },
  ]) {
    let calls = 0;
    await assert.rejects(initialize(env, async () => { calls++; return respond(); }), /do not rerun/i);
    assert.equal(calls, 1);
  }
});

test('only the checkout recipient can open what is printed in public Actions logs', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  const url = 'https://checkout.paystack.com/examplefixture';
  assert.throws(() => sealCheckout({}, { authorization_url: url }), /public key/);
  const sealed = sealCheckout({ CHECKOUT_RECIPIENT_PUBLIC_KEY: key }, { authorization_url: url });
  assert.ok(!sealed.includes(url));
  assert.equal(privateDecrypt({ key: privateKey, oaepHash: 'sha256' }, Buffer.from(sealed, 'base64')).toString(), url);
});
