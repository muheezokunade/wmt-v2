// Node 24 proxy only, not Cloudflare billing. Fresh synthetic keys, no network or account data.
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { run } from '../../../workers/notify/src/sender.ts';
import { sendPush } from '../../../workers/notify/src/webpush.ts';

function pair() {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const { x, y, d } = privateKey.export({ format: 'jwk' });
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]);
  return [point.toString('base64url'), d];
}
const [VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY] = pair();
const env = { SUPABASE_URL: 'https://db.invalid', SUPABASE_SERVICE_KEY: 'fixture', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, SEND_ENABLED: 'true' };
const devices = Array.from({ length: 48 }, (_, i) => ({
  endpoint: 'https://sink.invalid/' + i, p256dh: pair()[0], auth: randomBytes(16).toString('base64url'),
}));
let batch;
globalThis.fetch = async (url, opts) => {
  if (url.endsWith('/claim_notification_batch')) return Response.json(batch.slice(0, JSON.parse(opts.body).p_budget - 2));
  if (url.endsWith('/report_notifications')) return Response.json(1);
  if (url.startsWith('https://sink')) return new Response(null, { status: 201 });
  throw new Error('Unexpected request');
};
for (const n of [47, 30, 6, 5, 4, 3, 2]) {
  for (const origins of [1, n]) {
    batch = devices.slice(0, n).map((d, i) => ({
      id: String(i), user_id: 'synthetic', title: 'Reminder', body: 'Synthetic reminder', url: '/today', urgent: true,
      devices: [{ ...d, endpoint: 'https://sink' + i % origins + '.invalid/' + i }],
    }));
    const samples = [];
    for (let i = 0; i < 35; i++) {
      const start = process.cpuUsage();
      const result = await run(env, sendPush, n + 2);
      const { user, system } = process.cpuUsage(start);
      if (!result.sent || result.failed) throw new Error('Synthetic delivery failed');
      if (i >= 5) samples.push((user + system) / 1000);
      if (result.sent < n) break;
    }
    if (samples.length) {
      samples.sort((a, b) => a - b);
      console.log({ n, origins, medianMs: (samples[14] + samples[15]) / 2, p95Ms: samples[28] });
    }
  }
}
