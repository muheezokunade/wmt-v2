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
  globalThis.fetch = async (input, init) => router(readUrl(input), init);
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
    if (url.origin === DB && url.pathname === '/rest/v1/rpc/claim_notification_batch') {
      result.claimAttempts++;
      return dropTransport();
    }
    if (url.origin === DB && url.pathname === '/rest/v1/rpc/report_notifications') result.reports++;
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
    if (url.origin === DB && url.pathname === '/rest/v1/rpc/claim_pending_payments') {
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

export async function expiredSession() {
  const signedFor = [];
  const statuses = [];
  let session;
  return withFakeFetch((url, init) => {
    if (url.origin !== DB || url.pathname !== '/rest/v1/files') return neverForward(url);
    const auth = new Headers(init.headers).get('authorization');
    if (auth === 'Bearer expired') return new Response(null, { status: 401 });
    if (auth !== 'Bearer renewed') return neverForward(url);
    return Response.json([{ id: 'fixture', r2_key: 'fixture' }]);
  }, async () => {
    for (session of ['expired', 'renewed']) {
      const req = new Request('https://files.example.test/v1/files/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/link',
        { headers: { Authorization: 'Bearer '+session } });
      const response = await files(req, {
        SUPABASE_URL: DB, SUPABASE_ANON_KEY: 'fixture-only', ALLOWED_ORIGINS: 'https://app.example.test',
      }, { signedGetUrl: async () => { signedFor.push(session); return 'https://files.example.test/fixture'; } });
      statuses.push(response.status);
    }
    return { statuses, signedFor };
  });
}

// Model queued -> sending -> sent. A lost report has an ambiguous delivery outcome.
export async function interruptedSender() {
  const queued = Array.from({ length: 401 }, (_, i) => ({ id: String(i), devices: [{}] }));
  const sending = new Map();
  let minute = 0;
  const repeats = [];
  const pushed = new Set();
  const claimed = [];
  let acknowledged = 0;
  let dropped = false;
  return withFakeFetch((url, init) => {
    if (url.origin !== DB) return neverForward(url);
    const args = JSON.parse(init.body);
    if (url.pathname === '/rest/v1/rpc/claim_notification_batch') {
      // Each clock tick represents a minute. The SQL lease is separately checked by pgTAP.
      const stale = [];
      for (const [id, claim] of sending) {
        if (minute - claim.minute >= 10) {
          sending.delete(id);
          stale.push(claim.row);
        }
      }
      queued.unshift(...stale);
      // F-02: one push per (single-device) row, plus the claim and the one batch report.
      const batch = queued.splice(0, args.p_budget - 2);
      claimed.push(batch.length);
      for (const row of batch) sending.set(row.id, { row, minute });
      return Response.json(batch);
    }
    if (url.pathname !== '/rest/v1/rpc/report_notifications') return neverForward(url);
    // Lose the third run's whole batch report: its deliveries are ambiguous until the lease ends.
    if (acknowledged >= 96 && !dropped) { dropped = true; return dropTransport(); }
    for (const report of args.p_reports) {
      if (!report.sent || !sending.delete(report.id)) throw new Error('Incorrect delivery report');
      acknowledged++;
    }
    return Response.json(args.p_reports.length);
  }, async () => {
    const tick = () => notifications({ SUPABASE_URL: DB, SUPABASE_SERVICE_KEY: 'fixture-only',
      SEND_ENABLED: 'true', VAPID_PUBLIC_KEY: 'fixture-only', VAPID_PRIVATE_KEY: 'fixture-only' },
    async (_, payload) => {
      const { tag } = JSON.parse(payload);
      if (pushed.has(tag)) repeats.push({ tag, minute });
      pushed.add(tag);
      return 201;
    });
    let rejectedAt;
    for (; minute < 30; minute++) {
      try {
        await tick();
      } catch (error) {
        if (rejectedAt !== undefined || !error.message.startsWith('Notification delivery report failed')) throw error;
        rejectedAt = minute;
      }
      if (!queued.length && !sending.size) break;
    }
    return { claimed, acknowledged, stranded: sending.size, pushed: pushed.size, repeats, rejectedAt };
  });
}
