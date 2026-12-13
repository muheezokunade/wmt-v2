import { handle as files } from '../../workers/files/src/handler.ts';
import { run as notifications } from '../../workers/notify/src/sender.ts';
import { sweepPending } from '../../workers/payments/src/handler.ts';

const DB = 'https://db.example.test';
const REF = 'wmt_local_fixture';
const paymentEnv = { SUPABASE_URL: DB, SUPABASE_SERVICE_KEY: 'fixture-only', PAYSTACK_SECRET_KEY: 'fixture-only' };

const readUrl = input => new URL(input instanceof Request ? input.url : input);
const neverForward = url => { throw new Error('F-17 blocked unexpected fake request: '+url.pathname); };
const dropTransport = () => { throw new TypeError('F-17 fake connection dropped'); };

// Every request inside a scenario is intercepted; there is no fallback transport,
// no environment credentials, and no outward request even if a handler uses its normal provider URL.
async function withFakeFetch(router, testFunction) {
  const original = globalThis.fetch;
  globalThis.fetch = async input => router(readUrl(input));
  try { return await testFunction(); }
  finally { globalThis.fetch = original; }
}

export async function filesWhenDbDrops() {
  let storageTouched = 0;
  const touch = async () => { storageTouched++; throw new Error('Fixture storage should not be used'); };
  return withFakeFetch(url => {
    if (url.origin === DB && url.pathname === '/auth/v1/settings') return dropTransport();
    return neverForward(url);
  }, async () => {
    const r = await files(new Request('https://files.example.test/v1/health'), {
      SUPABASE_URL: DB, SUPABASE_ANON_KEY: 'fixture-only', ALLOWED_ORIGINS: 'https://app.example.test',
    }, { put: touch, signedGetUrl: touch, get: touch });
    return { status: r.status, dbKey: (await r.json()).db_key, storageTouched };
  });
}

export async function notificationWhenDbDrops() {
  const result = { rejected: false, claimAttempts: 0, pushes: 0, reports: 0 };
  return withFakeFetch(url => {
    if (url.origin === DB && url.pathname === '/rest/v1/rpc/claim_notifications') {
      result.claimAttempts++;
      return dropTransport();
    }
    if (url.origin === DB && url.pathname === '/rest/v1/rpc/report_notification') result.reports++;
    return neverForward(url);
  }, async () => {
    try {
      await notifications({ SUPABASE_URL: DB, SUPABASE_SERVICE_KEY: 'fixture-only', SEND_ENABLED: 'true',
        VAPID_PUBLIC_KEY: 'fixture-only', VAPID_PRIVATE_KEY: 'fixture-only' }, async () => {
        result.pushes++;
        throw new Error('No fixture push should be attempted');
      });
    } catch (error) {
      if (String(error).includes('F-17 fake connection dropped')) result.rejected = true;
      else throw error;
    }
    return result;
  });
}

export async function paymentSweepOutageScenario() {
  let providerAvailable = false;
  let stillPending = true;
  let writes = 0;
  return withFakeFetch(url => {
    if (url.origin === DB && url.pathname === '/rest/v1/rpc/pending_payments_to_verify') {
      return Response.json(stillPending ? [{ reference: REF }] : []);
    }
    // The genuine Worker constructs this URL, but it is handled locally by this fake.
    if (url.origin === 'https://api.paystack.co' && url.pathname === '/transaction/verify/'+REF) {
      if (!providerAvailable) return dropTransport();
      return Response.json({ status: true, data: { status: 'success', reference: REF, amount: 500000, currency: 'NGN' } });
    }
    if (url.origin === DB && url.pathname === '/rest/v1/rpc/apply_payment_success') {
      writes++;
      stillPending = false;
      return Response.json('applied');
    }
    return neverForward(url);
  }, async () => {
    const applied = await sweepPending(paymentEnv);
    const outage = { applied, writes, stillPending };
    providerAvailable = true;
    const recovered = await sweepPending(paymentEnv);
    const replayApplied = await sweepPending(paymentEnv);
    return { outage, recovered: { applied: recovered, replayApplied, totalWrites: writes } };
  });
}

export function denyUnknownFakeRequest() {
  return withFakeFetch(neverForward, () => fetch('https://unexpected.example.test/never-connect'));
}
