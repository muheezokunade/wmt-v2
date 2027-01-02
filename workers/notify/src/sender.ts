import type { Device, VapidKeys, sendPush } from './webpush';

/**
 * The notification sender (D-08, 01 Engineering Design 10). Every few minutes: claim the due
 * notifications from the database (claim_notification_batch applies dedupe, the daily cap and "no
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

/** kind: 'salah' for a salah alert (SALAH-ALERTS), which lives 20 minutes and offers "Turn off Salah alerts". */
export type Claimed = { id: string; user_id: string; title: string; body: string; url: string; urgent: boolean; devices: Device[]; kind?: string; seconds_left?: number | null };

/**
 * SALAH-ALERTS: a salah alert that can't reach the phone within 20 minutes is never shown late (Reviewer, #830 25 Dec 19:26).
 * The 20 minutes are the prayer's, not the push's: the claim says how many seconds are left of them.
 */
export const SALAH_TTL = 1200;
export type Push = typeof sendPush;

// New-style secret keys go in apikey only; a legacy service_role JWT in both headers.
const headers = (key: string): Record<string, string> =>
  key.startsWith('sb_')
    ? { apikey: key, 'Content-Type': 'application/json' }
    : { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

export async function rpc(env: Env, name: string, args: Record<string, unknown>): Promise<unknown> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: headers(env.SUPABASE_SERVICE_KEY),
    body: JSON.stringify(args),
  });
  if (!response.ok) throw new Error(`${name} failed: HTTP ${response.status}`);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

/**
 * full (F-02 step 2): the claim used the run's budget, so more may be due now. It is true when the room
 * left after the run is less than the largest member's devices in the batch: another of those would
 * not have fitted.
 */
export type RunResult = { mode: 'dry-run' | 'sent'; claimed: number; sent: number; failed: number; gone: number; requests: number; full: boolean };

/** Workers Free: 50 outside requests per invocation (claim, pushes and report all count). */
export const REQUEST_BUDGET = 50;

type Report = { id: string; sent: boolean; error: string | null; gone: string[] };

/**
 * One run (F-02): claim a batch that fits the run's request budget, push each to its devices, and
 * report the whole batch in one call. That is 1 claim + 1 push per device + 1 report, so up to 48
 * single-device reminders a run instead of the 15 that one report per notification allowed (A-03).
 * If the report fails, the claims stay "sending" and are reclaimed after 10 minutes.
 */
/**
 * othersFirst (SALAH-QUEUE): the cron's own run takes the other notices before salah alerts while queued runs take the
 * salah alerts, so everything else keeps moving at prayer time.
 */
export async function run(env: Env, push: Push, budget = REQUEST_BUDGET, synthetic?: Claimed[], othersFirst = false): Promise<RunResult> {
  if (env.SEND_ENABLED !== 'true' || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    return { mode: 'dry-run', claimed: 0, sent: 0, failed: 0, gone: 0, requests: 0, full: false };
  }
  const limit = Math.max(3, Math.min(REQUEST_BUDGET, Math.floor(budget)));
  const keys: VapidKeys = { tokens: new Map(), publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: 'https://wemovetomorrow.com' };
  // The drill supplies its entire claim in memory. Never fall through to either database RPC.
  const due = synthetic ?? ((await rpc(env, 'claim_notification_batch', othersFirst ? { p_budget: limit, p_others_first: true } : { p_budget: limit })) ?? []) as Claimed[];
  const result: RunResult = { mode: 'sent', claimed: due.length, sent: 0, failed: 0, gone: 0, requests: 1, full: false };
  if (due.length === 0) return result;

  const reports: Report[] = [];
  for (const n of due) {
    // The database fills the claim to the budget. Should a response ever hold more, stop and leave
    // the rest unreported, so they are reclaimed later rather than over-running the run's limit.
    if (result.requests + n.devices.length + 1 > limit) {
      result.full = true;
      break;
    }
    const salah = n.kind === 'salah';
    const payload = JSON.stringify({ title: n.title, body: n.body, url: n.url, tag: n.id, ...(salah ? { kind: 'salah' } : {}) });
    const gone: string[] = [];
    let delivered = false;
    let error: string | null = null;
    for (const device of n.devices) {
      result.requests += 1;
      try {
        const status = salah ? await push(device, payload, keys, true, undefined, Math.max(0, Math.min(SALAH_TTL, n.seconds_left ?? SALAH_TTL))) : await push(device, payload, keys, n.urgent);
        if (status === 404 || status === 410) gone.push(device.endpoint);
        else if (status >= 200 && status < 300) delivered = true;
        else error = `HTTP ${status}`;
      } catch (err) {
        error = err instanceof Error ? err.message : 'send failed';
      }
    }
    // Never log or report recipient details beyond what the database already holds.
    reports.push({ id: n.id, sent: delivered, error: delivered ? null : error ?? 'no device took it', gone });
    if (delivered) result.sent += 1;
    else result.failed += 1;
    result.gone += gone.length;
  }
  result.requests += 1;
  const widest = due.reduce((most, n) => Math.max(most, n.devices.length), 1);
  if (limit - result.requests < widest) result.full = true;
  try {
    if (!synthetic) await rpc(env, 'report_notifications', { p_reports: reports });
  } catch {
    throw new Error('Notification delivery report failed; unacknowledged claims can be retried');
  }
  return result;
}
