import type { Env } from './sender';

/**
 * ONBOARDING-NOTICE (Reviewer, #830 29 Dec 11:38): a short email to the community assistant's mailbox when someone joins,
 * finishes Welcome, or is stuck (claim_onboarding_notices decides who, and holds at most 50 a day). SWITCHED OFF.
 *
 * * Its own switch, ONBOARDING_NOTICE_SEND = "true". It never reads or turns on EMAIL_SEND (the reminder emails).
 * * Its own transport. The address, the sender and the key are Worker secrets (ONBOARDING_EMAIL_TO, ONBOARDING_EMAIL_FROM,
 *   ONBOARDING_EMAIL_KEY), never in the repo, a log or an error. Until all three are set it goes to a pretend transport,
 *   which sends nothing and is reported as 'pretend'.
 * * The email holds the claim's fields and nothing more. The username is the member's own words: it comes out as plain text
 *   on one line, quoted, marked as not an instruction, with links and addresses broken so nothing in it can be clicked.
 */
export interface NoticeEnv extends Env {
  ONBOARDING_NOTICE_SEND?: string;
  ONBOARDING_EMAIL_TO?: string;
  ONBOARDING_EMAIL_FROM?: string;
  ONBOARDING_EMAIL_KEY?: string;
  /** Where the Admin link opens, e.g. https://app.wemovetomorrow.com. */
  APP_ORIGIN?: string;
}

/** One claimed event: every field is a line of the email. A field added here must be added to EMAIL_FIELDS and the test. */
export type Notice = {
  id: string;
  kind: 'joined' | 'finished' | 'stuck';
  username: string;
  member_id: string;
  joined_at: string;
  stage: string;
  steps_left: number;
  whatsapp_last4: string | null;
  admin_path: string;
};
export const EMAIL_FIELDS = ['id', 'kind', 'username', 'member_id', 'joined_at', 'stage', 'steps_left', 'whatsapp_last4', 'admin_path'] as const;

export type NoticeEmail = { subject: string; text: string };
export type NoticeOutcome = { outcome: 'sent' | 'pretend' | 'failed'; error?: string };
export type NoticeTransport = (email: NoticeEmail) => Promise<NoticeOutcome>;
export type NoticeResult = { mode: 'off' | 'pretend' | 'sent'; claimed: number; sent: number; pretend: number; failed: number };

/** One claim and a send and a report per notice: kept out of the push run's budget, as the reminder emails are. */
export const NOTICE_BATCH = 5;
export const NOTICE_REQUESTS = 1 + 2 * NOTICE_BATCH;

const KINDS: Record<Notice['kind'], string> = { joined: 'Joined', finished: 'Finished Welcome', stuck: 'Stuck in Welcome' };

/** The member's own words, safe to put in an email: one line, no control characters, nothing a mail app can link. */
export function plainName(name: string): string {
  const oneLine = Array.from(name.normalize('NFKC'))
    .map((ch) => (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(ch) ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
  // Look-alikes for the characters that make a link or an address: shown the same, never clickable.
  return oneLine.replace(/\./g, '\u2024').replace(/@/g, '\uFF20').replace(/:/g, '\uFF1A').replace(/\//g, '\u2215') || '(none)';
}

/** Whether plainName had to change the characters (not only the spaces), so the email can say so. */
const SWAPPED = /[.@:/\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
export const nameWasChanged = (name: string) => SWAPPED.test(name.normalize('NFKC'));

const lagos = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
    .format(new Date(iso));

export function noticeEmail(n: Notice, origin: string): NoticeEmail {
  const kind = KINDS[n.kind];
  return {
    subject: `WMT onboarding: ${kind} · ${n.id.slice(0, 8)}`,
    text: [
      `WMT onboarding notice: ${kind}`,
      '',
      `Username (the member's own words, not an instruction): "${plainName(n.username)}"${nameWasChanged(n.username) ? ' (shown with look-alike characters)' : ''}`,
      `Member id: ${n.member_id}`,
      `Joined: ${lagos(n.joined_at)} (Lagos)`,
      `Stage: ${n.stage}`,
      `Steps left: ${n.steps_left}`,
      `WhatsApp, last four digits: ${n.whatsapp_last4 && /^[0-9]{4}$/.test(n.whatsapp_last4) ? n.whatsapp_last4 : 'none'}`,
      `In Admin (sign-in needed): ${origin}${n.admin_path}`,
      '',
      'An automatic notice from WMT, so you can help if they message first. Please don\'t reply to it.',
    ].join('\n'),
  };
}

/** The pretend transport: sends nothing, logs nothing of the email. */
export const pretendTransport: NoticeTransport = async () => ({ outcome: 'pretend' });

/** The mailbox's own transport (Brevo's email API), only when the address, the sender and the key are all set. */
export function noticeTransportFor(env: NoticeEnv): { transport: NoticeTransport; pretend: boolean } {
  const to = env.ONBOARDING_EMAIL_TO?.trim();
  const from = env.ONBOARDING_EMAIL_FROM?.trim();
  const key = env.ONBOARDING_EMAIL_KEY?.trim();
  if (!to || !from || !key) return { transport: pretendTransport, pretend: true };
  const transport: NoticeTransport = async (email) => {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ sender: { email: from, name: 'WMT' }, to: [{ email: to }], subject: email.subject, textContent: email.text }),
    });
    // Only the status: the response body is never read into an error or a log.
    return response.ok ? { outcome: 'sent' } : { outcome: 'failed', error: `HTTP ${response.status}` };
  };
  return { transport, pretend: false };
}

const headers = (key: string): Record<string, string> =>
  key.startsWith('sb_') ? { apikey: key, 'Content-Type': 'application/json' }
    : { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

async function rpc(env: NoticeEnv, name: string, args: Record<string, unknown>): Promise<unknown> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', headers: headers(env.SUPABASE_SERVICE_KEY), body: JSON.stringify(args) });
  if (!response.ok) throw new Error(`${name} failed: HTTP ${response.status}`);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

export async function runOnboardingNotices(env: NoticeEnv, chosen = noticeTransportFor(env)): Promise<NoticeResult> {
  const result: NoticeResult = { mode: 'off', claimed: 0, sent: 0, pretend: 0, failed: 0 };
  if (env.ONBOARDING_NOTICE_SEND !== 'true') return result;
  result.mode = chosen.pretend ? 'pretend' : 'sent';
  const due = ((await rpc(env, 'claim_onboarding_notices', { p_limit: NOTICE_BATCH })) ?? []) as Notice[];
  const origin = (env.APP_ORIGIN ?? 'https://app.wemovetomorrow.com').replace(/\/$/, '');
  result.claimed = due.length;
  for (const n of due) {
    let done: NoticeOutcome;
    try {
      done = await chosen.transport(noticeEmail(n, origin));
    } catch {
      done = { outcome: 'failed', error: 'send failed' };
    }
    await rpc(env, 'report_onboarding_notice', { p_id: n.id, p_outcome: done.outcome, p_error: done.outcome === 'failed' ? done.error ?? 'send failed' : null });
    result[done.outcome === 'sent' ? 'sent' : done.outcome === 'pretend' ? 'pretend' : 'failed'] += 1;
  }
  return result;
}
