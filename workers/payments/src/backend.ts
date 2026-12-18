/** What every part of the payments Worker talks to: its settings, our database and Paystack's own answer. */

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_KEY: string;
  PAYSTACK_SECRET_KEY: string;
  /** The webhook signing secret (whsec_…), for the Paystack-Signature header. */
  PAYSTACK_WEBHOOK_SECRET?: string;
  /** PAY-02: comma-separated exact origins allowed to start a payment (the app). */
  ALLOWED_ORIGINS?: string;
  /** "true" on staging only: also allow pull request previews (https://<branch>.wmt-v2.pages.dev). */
  ALLOW_PREVIEW_ORIGINS?: string;
  /** "true" only once Spaces have their own addresses (MT-08): also allow https://<space>.wemovetomorrow.com. */
  ALLOW_SPACE_ORIGINS?: string;
  /** AP-08 (#296): claim sizes per run, bounded by limits.ts (unset: the default). */
  RETRIES_BATCH_SIZE?: string;
  RENEWALS_BATCH_SIZE?: string;
  SWEEP_BATCH_SIZE?: string;
}

export function serviceHeaders(key: string): Record<string, string> {
  return key.startsWith('sb_')
    ? { apikey: key, 'Content-Type': 'application/json' }
    : { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
}

export async function rpc<T>(env: Env, name: string, args: Record<string, unknown>): Promise<T> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: serviceHeaders(env.SUPABASE_SERVICE_KEY),
    body: JSON.stringify(args),
  });
  if (!response.ok) {
    // PostgREST's message carries our exception name (not_allowed, already_paid, …).
    const detail = await response.text().catch(() => '');
    throw new Error(`${name}: HTTP ${response.status} ${detail.slice(0, 200)}`);
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** Asks Paystack for the transaction itself (never trust the webhook body alone). */
export async function verify(env: Env, reference: string): Promise<Record<string, unknown> | null> {
  const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}` },
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { status?: boolean; data?: Record<string, unknown> };
  return body.status ? (body.data ?? null) : null;
}
