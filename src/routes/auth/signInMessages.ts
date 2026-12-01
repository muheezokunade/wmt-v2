import { SignInError } from '../../lib/auth';

export const CODE_LENGTH = 6;
/** Supabase lets one email ask for a new code once a minute. */
export const RESEND_SECONDS = 60;
/** How long a code works. Must match the Email OTP expiry in Supabase Auth settings. */
export const CODE_MINUTES = 10;

/** Opens the season join page. /join/2027 moves into v2 with G-14; until then it is on the website. */
export const JOIN_URL = 'https://wemovetomorrow.com/2027';

const EMAIL_KEY = 'wmt.signin.email';
const SENT_AT_KEY = 'wmt.signin.sent_at';

export function signInMessage(error: unknown): string {
  const kind = error instanceof SignInError ? error.kind : 'unknown';
  switch (kind) {
    case 'rate-limited':
      return 'Too many codes asked for. Wait a minute, then try again.';
    case 'bad-code':
      return 'That code is wrong or has expired. Check the email, or send a new code.';
    case 'network':
      return 'No connection. Check your internet and try again.';
    default:
      return 'Something went wrong. Please try again.';
  }
}

/** m•••••@example.com, as on the canvas. */
export function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at < 1) return email;
  return `${email[0]}•••••${email.slice(at)}`;
}

function session(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function savePendingEmail(email: string, sentAt = Date.now()): void {
  try {
    session()?.setItem(EMAIL_KEY, email);
    session()?.setItem(SENT_AT_KEY, String(sentAt));
  } catch {
    // The code screen also works from React state.
  }
}

export function pendingEmail(): { email: string; sentAt: number } | null {
  try {
    const email = session()?.getItem(EMAIL_KEY);
    const sentAt = Number(session()?.getItem(SENT_AT_KEY) ?? 0);
    return email ? { email, sentAt } : null;
  } catch {
    return null;
  }
}

export function clearPendingEmail(): void {
  try {
    session()?.removeItem(EMAIL_KEY);
    session()?.removeItem(SENT_AT_KEY);
  } catch {
    // Nothing to clear.
  }
}
