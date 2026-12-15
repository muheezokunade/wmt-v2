import { createPublicKey, publicEncrypt } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export function preflight(env) {
  if (env.PROJECT_REF !== 'ymyijyrbcnudogecvacd' || env.GITHUB_RUN_ATTEMPT !== '1') throw new Error('First attempt on WMT staging only');
  if (!/^sk_test_[a-zA-Z0-9]+$/.test(env.PAYSTACK_SECRET_KEY ?? '')) throw new Error('A Paystack Test Mode key is required');
  const subdomain = env.STAGING_WORKERS_SUBDOMAIN ?? '';
  if (!/^[a-z0-9][a-z0-9-]*$/.test(subdomain)) throw new Error('Missing deployed staging Worker subdomain');
  const expected = `https://wmt-payments-staging.${subdomain}.workers.dev/v1/paystack/webhook`;
  if (env.CONFIRMED_TEST_WEBHOOK_URL !== expected) throw new Error('Paystack dashboard Test Mode URL must exactly match the deployed staging Worker');
  return expected;
}

function checkoutRecipient(env) {
  const b64 = env.CHECKOUT_RECIPIENT_PUBLIC_KEY ?? '';
  if (!/^[a-zA-Z0-9+/]{350,850}={0,2}$/.test(b64)) throw new Error('A checkout recipient public key is required');
  try {
    const key = createPublicKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== 'rsa' || ![2048, 3072, 4096].includes(key.asymmetricKeyDetails?.modulusLength)) {
      throw new Error('Unexpected recipient key');
    }
    return key;
  } catch {
    throw new Error('Expected a valid RSA checkout recipient public key');
  }
}

export function sealCheckout(env, checkout) {
  // The repository and its Actions logs are public. Never print an open session URL.
  return publicEncrypt({ key: checkoutRecipient(env), oaepHash: 'sha256' },
    Buffer.from(checkout.authorization_url)).toString('base64');
}

function fixtureFor(env) {
  const { email, reference, amount_kobo, currency } = JSON.parse(env.PAYMENT_FIXTURE ?? '{}');
  if (!/^wmt-staging-[a-z0-9-]+@example\.test$/.test(email ?? '') ||
      !/^wmt_[a-f0-9]{32}$/.test(env.PREVIOUS_PAYMENT_REFERENCE ?? '') ||
      reference !== env.PREVIOUS_PAYMENT_REFERENCE ||
      currency !== 'NGN' || !Number.isSafeInteger(amount_kobo) || amount_kobo < 1 || amount_kobo > 1_000_000) {
    throw new Error('Expected the one pending synthetic membership payment from run #30');
  }
  return { email, reference, amount_kobo, currency };
}

async function provider(env, request, path, options = {}) {
  let response;
  try {
    response = await request('https://api.paystack.co' + path, {
      ...options, redirect: 'error', signal: AbortSignal.timeout(25_000),
      headers: { Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' },
    });
  } catch {
    throw new Error('Provider outcome unknown; inspect the Paystack Test Mode dashboard. Do not rerun');
  }
  return { response, body: await response.json().catch(() => null) };
}

export async function proveOldReferenceAbsent(env, request = fetch) {
  preflight(env);
  fixtureFor(env);
  const { response, body } = await provider(env, request,
    '/transaction/verify/' + encodeURIComponent(env.PREVIOUS_PAYMENT_REFERENCE), { method: 'GET' });
  if (![400, 404].includes(response.status) || body?.status !== false ||
      !/^transaction reference not found\.?$/i.test(String(body?.message ?? '').trim())) {
    throw new Error(`Paystack did not explicitly confirm the old reference is absent (HTTP ${response.status}); do not initialize or rerun`);
  }
}

export async function initialize(env, request = fetch) {
  const webhook = preflight(env);
  const { email, reference, amount_kobo, currency } = fixtureFor(env);
  const { response, body } = await provider(env, request, '/transaction/initialize', {
    method: 'POST',
    // Paystack rejects the reserved .test domain; the Worker matches by reference, not email.
    body: JSON.stringify({ email: email.replace(/@example\.test$/, '@example.com'), reference, amount: String(amount_kobo), currency, channels: ['card'],
      // Override any account-wide return URL; the webhook setting is not changed.
      callback_url: new URL('/v1/paystack/test-checkout-return', webhook).href }),
  });
  const url = body?.data?.authorization_url;
  if (!response.ok || body?.status !== true || body?.data?.reference !== reference ||
      (body?.data?.domain != null && body.data.domain !== 'test') ||
      typeof url !== 'string' || !/^https:\/\/checkout\.paystack\.com\/[a-zA-Z0-9_-]+$/.test(url)) {
    const why = String(body?.message ?? '').replace(/[^\w .,:'-]/g, '').slice(0, 120);
    throw new Error(`Provider did not confirm the matching Test Mode checkout (HTTP ${response.status}: ${why}); do not rerun`);
  }
  return { authorization_url: url, reference };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] === 'preflight') preflight(process.env);
    else if (process.argv[2] === 'verify-old') await proveOldReferenceAbsent(process.env);
    else if (process.argv[2] === 'initialize') {
      // Test Mode only: a single-use Paystack-hosted test checkout, no card data and no money.
      // Printed so Muheez can open it on his phone (Reviewer, 15 Dec).
      const checkout = await initialize(process.env);
      console.log(JSON.stringify(checkout));
    }
    else throw new Error('Choose preflight, verify-old, or initialize');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
