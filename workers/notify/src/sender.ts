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
  });
  if (!response.ok) throw new Error(`${name} failed: HTTP ${response.status}`);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

export type RunResult = { mode: 'dry-run' | 'sent'; claimed: number; sent: number; failed: number; gone: number };

export async function run(env: Env, push: Push): Promise<RunResult> {
  if (env.SEND_ENABLED !== 'true' || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    return { mode: 'dry-run', claimed: 0, sent: 0, failed: 0, gone: 0 };
  }
  const keys: VapidKeys = { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: 'https://wemovetomorrow.com' };
  const due = ((await rpc(env, 'claim_notifications', { p_limit: 15 })) ?? []) as Claimed[];
  const result: RunResult = { mode: 'sent', claimed: due.length, sent: 0, failed: 0, gone: 0 };

  let requests = 1; // claim RPC
  let reportFailed = false;
  for (const n of due) {
    // Reserve one report call plus one provider request per device before sending.
    // Normally the DB returns only rows that fit. On a response that exceeds the
    // budget, leave unprocessed claims for lease recovery instead of over-running.
    const cost = n.devices.length + 1;
    if (requests + cost > 50) break;
    requests += cost;
    const payload = JSON.stringify({ title: n.title, body: n.body, url: n.url, tag: n.id });
    const gone: string[] = [];
    let delivered = false;
    let error: string | null = null;
    for (const device of n.devices) {
      try {
        const status = await push(device, payload, keys, n.urgent);
        if (status === 404 || status === 410) gone.push(device.endpoint);
        else if (status >= 200 && status < 300) delivered = true;
        else error = `HTTP ${status}`;
      } catch (err) {
        error = err instanceof Error ? err.message : 'send failed';
      }
    }
    try {
      await rpc(env, 'report_notification', { p_id: n.id, p_sent: delivered, p_error: delivered ? null : error ?? 'no device took it', p_gone_endpoints: gone });
    } catch {
      // Record the failed run after serving the remaining claims; unacknowledged
      // rows remain reclaimable. Never log arguments or recipient details.
      reportFailed = true;
    }
    if (delivered) result.sent += 1;
    else result.failed += 1;
    result.gone += gone.length;
  }
  if (reportFailed) throw new Error('Notification delivery report failed; unacknowledged claims can be retried');
  return result;
}
