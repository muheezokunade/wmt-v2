/**
 * MAIL-FALLBACK (Muheez via the Reviewer, #27, 23 Dec): sign-in emails through Supabase Auth's Send Email hook. Resend
 * first; Brevo when Resend certainly didn't take the email (its daily or monthly allowance is used up, it's busy, or it
 * refused). Built switched off: nothing is deployed, and the hook isn't on, so Supabase sends by SMTP as today.
 * docs/runbooks/mail-fallback.md says how it's switched on and off.
 *
 * The rules it keeps:
 *  1. One request, one email: Supabase's webhook-id is the key, in the ledger and as Resend's Idempotency-Key.
 *     If Resend may have taken the email (no answer, a server error), it's asked again with the same key, which can't
 *     send twice. If that's still unclear, Brevo is NOT tried: the person may already have the code, and if not they
 *     ask for a new one after a minute, which is a new request and can go through Brevo.
 *  2. No address or code in any log, error or alert: only fixed words and counts.
 *  3. A request without a valid signature is refused.
 *  4. When neither can send, Supabase is told "Email rate limit exceeded", the words the app already turns into
 *     "the sign-in emails are used up for now, use Google" (session.ts).
 *  5. Off is one switch: the hook off in Supabase.
 *  6. One alert a day when Brevo takes over, with counts only.
 */
import { claimOrNull, type Deps } from './deps';
import { TEMPLATES } from './templates';
import { sendBrevo, sendResend, type Email, type Result } from './providers';
import { verified } from './signature';
import type { Ledger, LedgerNamespace } from './ledger';

export interface Env {
  SEND_EMAIL_HOOK_SECRET?: string;
  RESEND_API_KEY?: string;
  BREVO_API_KEY?: string;
  /** "true" lets Brevo take over. Anything else: Resend only, as today. */
  BREVO_ON?: string;
  /** Brevo Free allows 300 a day; a little under it, so a code is never queued for tomorrow. */
  BREVO_DAILY_LIMIT?: string;
  MAIL_FROM_NAME?: string;
  MAIL_FROM_EMAIL?: string;
  LEDGER: LedgerNamespace;
}

export const ROUTE = '/v1/send-email';
/** Supabase gives a hook 5 seconds in all, its own retries included. Everything here ends well inside that. */
export const BUDGET_MS = 4_200;
const RESEND_FIRST_MS = 1_800;
const RESEND_AGAIN_MS = 1_200;
export const DEFAULT_BREVO_LIMIT = 290;
export const LIMIT_MESSAGE = 'Email rate limit exceeded';

const json = (status: number, body: unknown) => Response.json(body, { status });
const ok = () => json(200, {});
/** No retry-after header, so Supabase doesn't retry: nothing would change in the next two seconds. */
const failed = (message: string) => json(429, { error: { http_code: 429, message } });
const refused = (status: number, message: string) => json(status, { error: { http_code: status, message } });

type Payload = { user?: { email?: unknown }; email_data?: { token?: unknown; email_action_type?: unknown } };

/** Only the emails this app asks for: the code for a returning person, and the code for a new one. */
function templateFor(type: unknown) {
  if (type === 'magiclink' || type === 'email') return TEMPLATES.code;
  if (type === 'signup') return TEMPLATES.signup;
  return null;
}

export async function handleSendEmail(request: Request, env: Env, deps: Deps): Promise<Response> {
  const start = deps.now();
  if (new URL(request.url).pathname !== ROUTE) return refused(404, 'not_found');
  if (request.method !== 'POST') return refused(405, 'method_not_allowed');
  const signed = await verified(request, env.SEND_EMAIL_HOOK_SECRET, Math.floor(start / 1000));
  if (!signed) return refused(401, 'bad_signature');
  if (!env.RESEND_API_KEY || !env.MAIL_FROM_EMAIL) return failed('mail_not_set_up');

  let payload: Payload;
  try {
    payload = JSON.parse(signed.body) as Payload;
  } catch {
    return refused(400, 'invalid_payload');
  }
  const to = payload.user?.email;
  const token = payload.email_data?.token;
  const template = templateFor(payload.email_data?.email_action_type);
  if (!template) return refused(400, 'email_type_not_handled');
  if (typeof to !== 'string' || !to.includes('@') || typeof token !== 'string' || !/^[0-9]{6,10}$/.test(token)) {
    return refused(400, 'invalid_payload');
  }

  // Without the ledger (it can't be reached), Resend's own key still stops a second email, but Brevo can't be counted.
  const ledger = await claimOrNull(deps, signed.id, start);
  if (ledger?.claim === 'done' || ledger?.claim === 'busy') return ok();

  const email: Email = { to, subject: template.subject, html: template.html.replace('{{ .Token }}', token) };
  const left = () => BUDGET_MS - (deps.now() - start);
  const fromName = env.MAIL_FROM_NAME || 'WMT';
  const from = `${fromName} <${env.MAIL_FROM_EMAIL}>`;
  const finish = async (outcome: Result['result'], provider: 'resend' | 'brevo' | null) => {
    try { await ledger?.store.finish(signed.id, outcome, provider); } catch { /* the email is already decided */ }
  };

  let first = await sendResend(deps.fetch, env.RESEND_API_KEY, from, email, signed.id, Math.min(RESEND_FIRST_MS, left()));
  if (first.result === 'unknown' && left() > RESEND_AGAIN_MS + 100) {
    first = await sendResend(deps.fetch, env.RESEND_API_KEY, from, email, signed.id, Math.min(RESEND_AGAIN_MS, left() - 100));
  }
  if (first.result === 'sent') { await finish('sent', 'resend'); return ok(); }
  if (first.result === 'unknown') { await finish('unknown', 'resend'); return ok(); }

  // Resend certainly didn't send it.
  const day = new Date(start).toISOString().slice(0, 10);
  const limit = Number(env.BREVO_DAILY_LIMIT) > 0 ? Number(env.BREVO_DAILY_LIMIT) : DEFAULT_BREVO_LIMIT;
  let reserved = false;
  if (env.BREVO_ON === 'true' && env.BREVO_API_KEY && ledger) {
    try { reserved = await ledger.store.reserveBrevo(day, limit); } catch { reserved = false; }
  }
  if (!reserved) { await finish('not_sent', null); return failed(LIMIT_MESSAGE); }

  const second = await sendBrevo(deps.fetch, env.BREVO_API_KEY!, fromName, env.MAIL_FROM_EMAIL, email, left() - 100);
  if (second.result === 'not_sent') {
    try { await ledger!.store.releaseBrevo(day); } catch { /* counted once too many: only safer */ }
    await finish('not_sent', null);
    return failed(LIMIT_MESSAGE);
  }
  await finish(second.result, 'brevo');
  deps.later(alertIfFirst(deps, ledger!.store, day, first.reason));
  return ok();
}

/** Once a day, the first time Brevo takes over: why Resend didn't, and today's counts. No address, no code. */
async function alertIfFirst(deps: Deps, store: Ledger, day: string, reason: string) {
  try {
    if (!(await store.alertOnce(day))) return;
    const n = await store.counts(day);
    deps.alert(`WMT mail: Brevo took over sign-in emails today (${reason}). So far today: ${n.resend} by Resend, ${n.brevo} by Brevo, ${n.failed} not sent.`, day);
  } catch {
    /* an alert never changes an email */
  }
}
