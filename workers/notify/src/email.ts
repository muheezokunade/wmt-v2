import type { Env } from './sender';

/**
 * D-08: reminder emails, SWITCHED OFF until Muheez picks a provider. Only urgent reminders for a member
 * with no push device, at most 2 a day each (claim_emails decides). Each run: claim, send through the
 * transport, report back. Nothing happens unless EMAIL_SEND is "true" AND a transport exists, and no
 * transport ships yet: adding the chosen provider is one function in transportFor().
 */
export interface EmailEnv extends Env {
  /** "true" to send; anything else is a dry run. */
  EMAIL_SEND?: string;
  /** The chosen provider's name, once there is one. */
  EMAIL_PROVIDER?: string;
  /** Where the email's link opens, e.g. https://app.wemovetomorrow.com. */
  APP_ORIGIN?: string;
}

export type EmailMessage = { to: string; subject: string; text: string };
export type EmailTransport = (message: EmailMessage) => Promise<{ ok: boolean; error?: string }>;
export type EmailResult = { mode: 'dry-run' | 'sent'; claimed: number; sent: number; failed: number };

/** The provider's sender. None yet: Muheez chooses (the B-12 mail account or an email API). */
export function transportFor(env: EmailEnv): EmailTransport | null {
  // Each provider is one case here, keyed by EMAIL_PROVIDER, with its key as a Worker secret. None yet.
  switch (env.EMAIL_PROVIDER) {
    default:
      return null;
  }
}

const headers = (key: string): Record<string, string> =>
  key.startsWith('sb_') ? { apikey: key, 'Content-Type': 'application/json' }
    : { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

async function rpc(env: EmailEnv, name: string, args: Record<string, unknown>): Promise<unknown> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', headers: headers(env.SUPABASE_SERVICE_KEY), body: JSON.stringify(args) });
  if (!response.ok) throw new Error(`${name} failed: HTTP ${response.status}`);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

type Claimed = { id: string; email: string; title: string; body: string; url: string };

/** F-02: one email run's outside requests (1 claim + a send and a report per email), kept out of the push run's budget. */
export const EMAIL_BATCH = 10;
export const EMAIL_REQUESTS = 1 + 2 * EMAIL_BATCH;

export async function runEmail(env: EmailEnv, send: EmailTransport | null): Promise<EmailResult> {
  if (env.EMAIL_SEND !== 'true' || !send) return { mode: 'dry-run', claimed: 0, sent: 0, failed: 0 };
  const due = ((await rpc(env, 'claim_emails', { p_limit: EMAIL_BATCH })) ?? []) as Claimed[];
  const origin = (env.APP_ORIGIN ?? 'https://app.wemovetomorrow.com').replace(/\/$/, '');
  const result: EmailResult = { mode: 'sent', claimed: due.length, sent: 0, failed: 0 };
  for (const n of due) {
    let outcome: { ok: boolean; error?: string };
    try {
      outcome = await send({
        to: n.email,
        subject: n.title,
        text: `${n.body}\n\nOpen WMT: ${origin}${n.url}\n\nYou get this email because WMT couldn't reach your phone. Turn notifications on in Settings to get these on your phone instead.`,
      });
    } catch (err) {
      outcome = { ok: false, error: err instanceof Error ? err.message : 'send failed' };
    }
    await rpc(env, 'report_email', { p_id: n.id, p_sent: outcome.ok, p_error: outcome.ok ? null : outcome.error ?? 'send failed' });
    if (outcome.ok) result.sent += 1;
    else result.failed += 1;
  }
  return result;
}
