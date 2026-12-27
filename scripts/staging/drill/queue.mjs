// The only queue is this runner's list of synthetic IDs. No account, subscription
// or notification is looked up. Never retry an ambiguous response.
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export async function drain({ tag, total, sink, sender, service }, request = fetch, wait = sleep, log = console.log) {
  const account = /^https:\/\/wmt-push-sink-staging\.([a-z0-9-]+)\.workers\.dev$/.exec(sink)?.[1];
  if (!account || sender !== 'https://wmt-notify-staging.' + account + '.workers.dev' ||
      !/^\d{1,20}$/.test(tag) || ![80, 150, 1000].includes(total) || !service) throw Error('Invalid staging drill settings');
  if (total === 150) return drainQueue({ tag, total, sink, sender, service }, request, wait, log);
  const route = sender + '/v1/drill/' + tag + '/';
  const get = url => request(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if ((await get(route + '0')).status !== 405) throw Error('Isolated handler unavailable');
  const health = await get(sink + '/v1/health');
  if (!health.ok || (await health.json()).ok !== true) throw Error('Fake sink unavailable');

  const token = createHash('sha256').update('wmt-notify-drain:' + service).digest('hex');
  const { x, y } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ format: 'jwk' });
  const p256dh = Buffer.concat([Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]).toString('base64url');
  const auth = randomBytes(16).toString('base64url');
  const queue = Array.from({ length: total }, (_, i) => i);
  let first, last, minute = 0;
  while (queue.length) {
    const tick = Date.now();
    const offset = queue[0];
    const count = Math.min(queue.length, 9);
    const response = await request(route + offset, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
      headers: { 'x-notify-drain': token, 'x-notify-hop': '1', 'content-type': 'application/json' },
      body: JSON.stringify({ tag, sink, total, auth, p256dh }),
    });
    if (!response.ok) {
      const reason = (await response.json().catch(() => null))?.error;
      const allowed = ['synthetic delivery failed', 'synthetic hop failed', 'wrong synthetic receipt', 'missing binding'];
      throw Error('Staging drill HTTP ' + response.status + ': ' + (allowed.includes(reason) ? reason : 'unknown'));
    }
    const receipt = await response.json();
    if (receipt.tag !== tag || receipt.offset !== offset || receipt.sent !== count ||
        !Number.isSafeInteger(receipt.first) || !Number.isSafeInteger(receipt.last) ||
        receipt.first <= 0 || receipt.last < receipt.first || receipt.first < (last ?? 0)) throw Error('Invalid receipt');
    first ??= receipt.first;
    last = receipt.last;
    queue.splice(0, count);
    log('minute ' + (++minute) + ': ' + count + ' delivered, ' + queue.length + ' remaining');
    if (queue.length) await wait(Math.max(0, 60000 - (Date.now() - tick)));
  }
  log(total + ' delivered in ' + minute + ' ticks, first-to-last ' + (last - first) + ' ms');
}

// SALAH-QUEUE (Reviewer, #830 27 Dec 01:12): 150 synthetic salah alerts through the queue, all at once, as at a prayer's
// minute. The Worker queues 50 runs of three and says when; the tail proves the rest (verify-queue.jq). Only numbers.
export async function drainQueue({ tag, total, sink, sender, service }, request = fetch, wait = sleep, log = console.log) {
  const get = url => request(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  const health = await get(sink + '/v1/health');
  if (!health.ok || (await health.json()).ok !== true) throw Error('Fake sink unavailable');
  const token = createHash('sha256').update('wmt-notify-drain:' + service).digest('hex');
  const { x, y } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ format: 'jwk' });
  const p256dh = Buffer.concat([Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]).toString('base64url');
  const auth = randomBytes(16).toString('base64url');
  const response = await request(sender + '/v1/drill-queue/' + tag, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { 'x-notify-drain': token, 'content-type': 'application/json' },
    body: JSON.stringify({ tag, sink, total, auth, p256dh }),
  });
  if (!response.ok) {
    const reason = (await response.json().catch(() => null))?.error;
    throw Error('Staging queue drill HTTP ' + response.status + ': ' + (['no queue', 'invalid synthetic batch', 'staging only'].includes(reason) ? reason : 'unknown'));
  }
  const receipt = await response.json();
  if (receipt.tag !== tag || receipt.queued !== total / 3 || !Number.isSafeInteger(receipt.at) || receipt.at <= 0) throw Error('Invalid receipt');
  log(total + ' synthetic devices queued as ' + receipt.queued + ' runs; waiting 3 minutes and 20 seconds for the tail');
  await wait(200000);
  log('queued at ' + receipt.at);
  return receipt.at;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { TAG, TOTAL, SINK_URL, NOTIFY_URL, SUPABASE_SERVICE_KEY } = process.env;
  const at = await drain({ tag: TAG, total: Number(TOTAL), sink: SINK_URL, sender: NOTIFY_URL, service: SUPABASE_SERVICE_KEY },
    fetch, sleep, line => { console.log(line); appendFileSync('drill-report.txt', line + '\n'); });
  // The queue drill's proof needs when the runs were queued (numbers only).
  if (Number(TOTAL) === 150) appendFileSync('queued-at.txt', String(at));
}
