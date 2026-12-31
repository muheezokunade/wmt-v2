import type { Env } from './sender';
import { paymentEmail, type PaymentFacts } from './paymentEmailWords';

/**
 * PAYMENT-EMAIL: one email after each membership payment, through Brevo. Every minute it asks the database (20270222997595) which paid
 * memberships have had none, sends 2 and reports back. It's off unless PAYMENT_EMAIL_SEND is "true" and there's a key and an address to
 * send from: then it asks for nothing. The flag `payment_email` in the database is the second switch, and the quick one.
 * D-08's reminder emails (email.ts) are apart, with their own switch, and stay off.
 */
export interface PaymentEmailEnv extends Env {
  /** "true" to send; anything else is off. */
  PAYMENT_EMAIL_SEND?: string;
  /** Brevo's API key: a Worker secret. Without it nothing is sent. */
  BREVO_API_KEY?: string;
  /** The address it comes from, on a domain Brevo has checked, and the one replies go to. */
  PAYMENT_EMAIL_FROM?: string;
  PAYMENT_EMAIL_REPLY_TO?: string;
  /** How many may go in a day; the rest wait for the next. Brevo's 300 a day are shared with the sign-in codes. */
  PAYMENT_EMAIL_DAILY?: string;
  /** On staging, the one address that may be emailed (a secret); without it staging sends nothing. Its members are made up. */
  PAYMENT_EMAIL_ONLY?: string;
  SENTRY_ENVIRONMENT?: string;
  /** Where the pictures and the button live, e.g. https://app.wemovetomorrow.com. */
  APP_ORIGIN?: string;
}
export type PaymentEmailResult = { mode: 'off' | 'on'; claimed: number; sent: number; later: number; unsure: number };

/** Workers Free: 50 outside requests a minute in all (extraRuns.ts adds them up). A claim, then a send and a report for each. */
export const PAYMENT_EMAIL_BATCH = 2;
export const PAYMENT_EMAIL_REQUESTS = 1 + 2 * PAYMENT_EMAIL_BATCH;
const DAILY = 100;
const FROM_NAME = 'We Move Tomorrow';
const ADDRESS = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

async function rpc(env: Env, name: string, args: Record<string, unknown>): Promise<unknown> {
  const key = env.SUPABASE_SERVICE_KEY;
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json', ...(key.startsWith('sb_') ? {} : { Authorization: `Bearer ${key}` }) },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`${name} failed: HTTP ${response.status}`);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

type Outcome = { result: 'sent' | 'refused' | 'hold' | 'unsure'; code: string | null };
// Not about this email: the key (or Brevo's list of allowed addresses), the day's allowance, too many at once.
const HOLD = new Set([401, 402, 403, 429]);
const HOLD_CODES = new Set(['not_enough_credits', 'unauthorized', 'permission_denied', 'account_under_validation']);

/** One email to Brevo. Never throws, and gives back only a plain code: Brevo's own words can repeat the address. */
export async function sendWithBrevo(env: PaymentEmailEnv, to: string, id: string, mail: { subject: string; html: string; text: string }): Promise<Outcome> {
  let response: Response;
  try {
    response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': env.BREVO_API_KEY!, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: FROM_NAME, email: env.PAYMENT_EMAIL_FROM },
        ...(env.PAYMENT_EMAIL_REPLY_TO ? { replyTo: { email: env.PAYMENT_EMAIL_REPLY_TO } } : {}),
        to: [{ email: to }],
        subject: mail.subject, htmlContent: mail.html, textContent: mail.text,
        headers: { IdempotencyKey: id },
        tags: ['payment'],
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // It may have arrived and only the answer got lost, so it's never sent again.
    return { result: 'unsure', code: 'no_answer' };
  }
  if (response.ok) return { result: 'sent', code: null };
  const said = await response.json().then((b) => (b as { code?: unknown } | null)?.code, () => null);
  const code = typeof said === 'string' && /^[a-z_]{1,40}$/.test(said) ? said : `HTTP_${response.status}`;
  return { result: HOLD.has(response.status) || HOLD_CODES.has(code) ? 'hold' : 'refused', code };
}

/** Switched on, with everything it needs. */
export const paymentEmailOn = (env: PaymentEmailEnv): boolean =>
  env.PAYMENT_EMAIL_SEND === 'true' && Boolean(env.BREVO_API_KEY) && ADDRESS.test(env.PAYMENT_EMAIL_FROM ?? '')
  && (env.SENTRY_ENVIRONMENT !== 'staging' || ADDRESS.test(env.PAYMENT_EMAIL_ONLY ?? ''));

export async function runPaymentEmails(env: PaymentEmailEnv): Promise<PaymentEmailResult> {
  const on = paymentEmailOn(env);
  const result: PaymentEmailResult = { mode: on ? 'on' : 'off', claimed: 0, sent: 0, later: 0, unsure: 0 };
  if (!on) return result;
  // A limit that isn't a number is the usual one, never none. 0 is none today.
  const daily = /^\d{1,4}$/.test(env.PAYMENT_EMAIL_DAILY ?? '') ? Number(env.PAYMENT_EMAIL_DAILY) : DAILY;
  const due = ((await rpc(env, 'claim_payment_emails', { p_limit: PAYMENT_EMAIL_BATCH, p_daily: daily, p_only: env.PAYMENT_EMAIL_ONLY || null })) ?? []) as PaymentFacts[];
  result.claimed = due.length;
  const origin = env.APP_ORIGIN ?? 'https://app.wemovetomorrow.com';
  let held: Outcome | null = null;
  for (const facts of due) {
    let outcome: Outcome;
    if (held) outcome = held;   // the next would be refused the same way
    else {
      try {
        outcome = await sendWithBrevo(env, facts.email, facts.id, paymentEmail(facts, origin));
      } catch {
        outcome = { result: 'refused', code: 'not_built' };
      }
    }
    if (outcome.result === 'hold') held = outcome;
    // If this report is lost, the database counts it as unsure after 10 minutes and never sends it again.
    await rpc(env, 'report_payment_email', { p_id: facts.id, p_result: outcome.result, p_code: outcome.code }).catch(() => console.error('notify payment email: a report was lost'));
    if (outcome.result === 'sent') result.sent += 1;
    else if (outcome.result === 'unsure') result.unsure += 1;
    else result.later += 1;
  }
  return result;
}

/** One minute's run. Never throws, and logs counts only. Off, it says nothing. */
export async function paymentEmails(env: PaymentEmailEnv, log: Pick<Console, 'log' | 'error'> = console): Promise<void> {
  try {
    const r = await runPaymentEmails(env);
    if (r.mode === 'on') log.log(`notify payment email: ${r.claimed} claimed, ${r.sent} sent, ${r.later} for later, ${r.unsure} unsure`);
    else if (env.PAYMENT_EMAIL_SEND === 'true') log.log('notify payment email: off, a setting is missing');
  } catch (err) {
    log.error(`notify payment email: ${err instanceof Error ? err.message : 'failed'}`);
  }
}
