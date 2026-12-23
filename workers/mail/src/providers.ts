/**
 * MAIL-FALLBACK: the two senders. Each answer is one of three:
 *   sent      - the service took the email;
 *   not_sent  - the service certainly didn't take it (it said why), so the other one may try;
 *   unknown   - no answer, a server error, or an answer we can't read: it may have gone.
 * `reason` is a fixed word, never the service's own text (which can quote the address).
 */
export type Result = { result: 'sent' | 'not_sent' | 'unknown'; reason: string };
export type Email = { to: string; subject: string; html: string };
export type Fetch = (input: string, init: RequestInit) => Promise<Response>;

async function post(send: Fetch, url: string, init: RequestInit, timeoutMs: number): Promise<Response | 'timeout' | 'network'> {
  if (timeoutMs <= 0) return 'timeout';
  try {
    return await send(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError') ? 'timeout' : 'network';
  }
}

/** Resend's error names that certainly mean "not sent" and that the other service can make up for. */
const RESEND_REFUSED = new Set(['daily_quota_exceeded', 'monthly_quota_exceeded', 'rate_limit_exceeded']);

/**
 * Resend, with the hook's id as its Idempotency-Key: Resend keeps it for 24 hours, so sending again with the same key
 * never sends a second email. That makes a retry after "no answer" safe, which a second service never is.
 */
export async function sendResend(send: Fetch, key: string, from: string, email: Email, idempotencyKey: string, timeoutMs: number): Promise<Result> {
  const response = await post(send, 'https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
      'User-Agent': 'wmt-mail',
    },
    body: JSON.stringify({ from, to: [email.to], subject: email.subject, html: email.html }),
  }, timeoutMs);
  if (response === 'timeout' || response === 'network') return { result: 'unknown', reason: `resend_${response}` };
  if (response.ok) return { result: 'sent', reason: 'resend_ok' };
  const name = await response.json().then((body: { name?: unknown }) => (typeof body?.name === 'string' ? body.name : ''), () => '');
  if (response.status === 429) return RESEND_REFUSED.has(name) ? { result: 'not_sent', reason: name } : { result: 'not_sent', reason: 'resend_429' };
  // 409: the same key is still being handled, or was used for something else. Either way it may have gone.
  if (response.status === 409 || response.status >= 500) return { result: 'unknown', reason: `resend_${response.status}` };
  return { result: 'not_sent', reason: `resend_${response.status}` };
}

/** Brevo's transactional API (201 = taken). It has no idempotency key, so it is tried at most once per request. */
export async function sendBrevo(send: Fetch, key: string, fromName: string, fromEmail: string, email: Email, timeoutMs: number): Promise<Result> {
  const response = await post(send, 'https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ sender: { name: fromName, email: fromEmail }, to: [{ email: email.to }], subject: email.subject, htmlContent: email.html }),
  }, timeoutMs);
  if (response === 'timeout' || response === 'network') return { result: 'unknown', reason: `brevo_${response}` };
  if (response.ok) return { result: 'sent', reason: 'brevo_ok' };
  if (response.status >= 500) return { result: 'unknown', reason: `brevo_${response.status}` };
  return { result: 'not_sent', reason: `brevo_${response.status}` };
}
