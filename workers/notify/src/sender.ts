import type { Device, VapidKeys } from './webpush';

/**
 * The notification sender (D-08, 01 Engineering Design 10). Every few minutes: claim the due
 * notifications from the database (claim_notifications applies dedupe, the daily cap and "no
 * device"), push each to the member's devices, and report back (devices that are gone are
 * removed). Until SEND_ENABLED is "true" it only counts what is due and sends nothing.
 */
export interface Env {
  SUPABASE_URL: string;
  /** Service key: only this Worker holds it (01 3, 11). */
  SUPABASE_SERVICE_KEY: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** "true" to send; anything else is a dry run. */
  SEND_ENABLED?: string;
  /** Bounded throughput knobs; increase only after measuring the existing plan. */
  NOTIFY_BATCH_SIZE?: string;
  NOTIFY_MAX_BATCHES?: string;
  NOTIFY_CONCURRENCY?: string;
}

export type Claimed = { id: string; user_id: string; title: string; body: string; url: string; urgent: boolean; devices: Device[] };
export type Push = (device: Device, payload: string, keys: VapidKeys, urgent: boolean) => Promise<number>;

// New-style secret keys go in apikey only; a legacy service_role JWT in both headers.
const headers = (key: string): Record<string, string> =>
  key.startsWith('sb_')
    ? { apikey: key, 'Content-Type': 'application/json' }
    : { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

async function rpc(env: Env, name: string, args: Record<string, unknown>): Promise<unknown> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: headers(env.SUPABASE_SERVICE_KEY),
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`${name} failed: HTTP ${response.status}`);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

export type RunResult = {
  mode: 'dry-run' | 'sent'; claimed: number; sent: number; failed: number; gone: number;
  queueDepth?: number; oldestDueAgeSeconds?: number; reportFailures?: number;
  stopped?: 'batch-limit' | 'time-budget' | 'drained' | 'report-error';
};

function bounded(value: string | undefined, fallback: number, max: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : fallback;
}

// Counts due queued rows only, not future notifications. Include the oldest queued row
// in the same PostgREST response; no IDs, content or member information enter logs.
async function queueMetrics(env: Env): Promise<{ queueDepth: number; oldestDueAgeSeconds: number }> {
  const at = Date.now();
  const params = new URLSearchParams({
    select: 'send_after', push_status: 'eq.queued', send_after: 'lte.' + new Date(at).toISOString(),
    order: 'send_after.asc', limit: '1',
  });
  const response = await fetch(env.SUPABASE_URL + '/rest/v1/notifications?' + params, {
    headers: { ...headers(env.SUPABASE_SERVICE_KEY), Prefer: 'count=exact' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error('notification queue metrics failed: HTTP ' + response.status);
  const range = response.headers.get('Content-Range') ?? '';
  const count = range.match(/\/(\d+)$/);
  if (!count) throw new Error('notification queue count unavailable');
  const rows = await response.json() as Array<{ send_after: string }>;
  const depth = Number(count[1]);
  const oldest = rows[0] ? Date.parse(rows[0].send_after) : at;
  if (!Number.isFinite(oldest) || (depth > 0 && !rows.length)) throw new Error('notification queue age unavailable');
  return { queueDepth: depth, oldestDueAgeSeconds: Math.max(0, Math.floor((at - oldest) / 1000)) };
}

export async function run(env: Env, push: Push): Promise<RunResult> {
  if (env.SEND_ENABLED !== 'true' || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    return { mode: 'dry-run', claimed: 0, sent: 0, failed: 0, gone: 0 };
  }
  const keys: VapidKeys = { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: 'https://wemovetomorrow.com' };
  const batchSize = bounded(env.NOTIFY_BATCH_SIZE, 200, 500); // database claim maximum is 500
  const maxBatches = bounded(env.NOTIFY_MAX_BATCHES, 5, 10);
  const concurrency = bounded(env.NOTIFY_CONCURRENCY, 4, 5); // leave a connection free for runtime work
  const started = Date.now();
  const result: RunResult = { mode: 'sent', claimed: 0, sent: 0, failed: 0, gone: 0, reportFailures: 0, stopped: 'batch-limit' };
  const seen = new Set<string>();

  // Finish the current claim before making another. Do not requeue a notification after
  // an uncertain push/report outcome: at-most-once delivery is preferable to duplicates.
  async function deliver(n: Claimed): Promise<void> {
    const payload = JSON.stringify({ title: n.title, body: n.body, url: n.url, tag: n.id });
    const gone: string[] = [];
    let delivered = false;
    let error: string | null = null;
    for (const device of n.devices) {
      try {
        const status = await push(device, payload, keys, n.urgent);
        if (status === 404 || status === 410) gone.push(device.endpoint);
        else if (status >= 200 && status < 300) delivered = true;
        else error = 'HTTP ' + status;
      } catch {
        error = 'send failed'; // never persist a device endpoint or transport exception
      }
    }
    if (delivered) result.sent += 1;
    else result.failed += 1;
    result.gone += gone.length;
    try {
      await rpc(env, 'report_notification', { p_id: n.id, p_sent: delivered, p_error: delivered ? null : error ?? 'no device took it', p_gone_endpoints: gone });
    } catch {
      result.reportFailures = (result.reportFailures ?? 0) + 1;
    }
  }

  for (let batch = 0; batch < maxBatches; batch += 1) {
    // A soft deadline: finish already claimed rows; never claim more after four minutes.
    if (Date.now() - started >= 240_000) { result.stopped = 'time-budget'; break; }
    const due = ((await rpc(env, 'claim_notifications', { p_limit: batchSize })) ?? []) as Claimed[];
    const unique = due.filter(n => {
      if (seen.has(n.id)) return false;
      seen.add(n.id);
      return true;
    });
    result.claimed += unique.length;
    // Sequential per member: no parallel reports/pushes for two notifications to one member.
    const groups = new Map<string, Claimed[]>();
    for (const n of unique) {
      const group = groups.get(n.user_id) ?? [];
      group.push(n);
      groups.set(n.user_id, group);
    }
    const work = [...groups.values()];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(concurrency, work.length) }, async () => {
      while (next < work.length) {
        const group = work[next++];
        if (!group) break;
        for (const n of group) await deliver(n);
      }
    }));
    const metrics = await queueMetrics(env);
    Object.assign(result, metrics);
    if (result.reportFailures) { result.stopped = 'report-error'; break; }
    if (metrics.queueDepth === 0) { result.stopped = 'drained'; break; }
    // claim_notifications may filter a whole batch (no device/cap/expiry).
    // Continue while due rows remain, up to the configured cap.
  }
  return result;
}
