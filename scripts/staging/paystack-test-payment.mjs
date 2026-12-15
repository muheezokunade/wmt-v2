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

export async function charge(env, request = fetch) {
  const webhook = preflight(env);
  const { email, reference, amount_kobo, currency } = JSON.parse(env.PAYMENT_FIXTURE ?? '{}');
  if (!/^wmt-staging-[a-z0-9-]+@example\.test$/.test(email ?? '') || !/^wmt_[a-f0-9]{32}$/.test(reference ?? '')
      || currency !== 'NGN' || !Number.isSafeInteger(amount_kobo) || amount_kobo < 1 || amount_kobo > 1_000_000) {
    throw new Error('Expected one bounded WMT synthetic membership payment');
  }
  let response;
  try {
    response = await request('https://api.paystack.co/charge', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(25_000),
      headers: { Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, reference, amount: String(amount_kobo), currency,
        // Paystack's public, successful Test Mode fixture. Not customer card data.
        card: { number: '4084084084084081', cvv: '408', expiry_month: '12', expiry_year: '39' } }),
    });
  } catch {
    throw new Error('Provider request outcome unknown; inspect the Test Mode dashboard before any further action. Do not rerun');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.status !== true || body?.data?.domain !== 'test' || body?.data?.status !== 'success'
      || body?.data?.reference !== reference || body?.data?.amount !== amount_kobo || !Number.isSafeInteger(body?.data?.id)) {
    throw new Error(`Provider did not confirm the matching Test Mode payment (HTTP ${response.status}); do not rerun`);
  }
  return { transaction_id: body.data.id, reference, webhook };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] === 'preflight') preflight(process.env);
    else console.log(JSON.stringify(await charge(process.env)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
