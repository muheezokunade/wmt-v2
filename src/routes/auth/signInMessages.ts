import { SignInError } from '../../lib/auth';

/** A-07: Supabase sends 8-digit email sign-in codes (supabase/auth.json mailer_otp_length). */
export const CODE_LENGTH = 8;
/**
 * A-07 changeover: auth-config moves staging to 8 digits when the change merges, and production only
 * by a manual run from main. Until both send 8, a whole 6-digit code that arrives at once (paste,
 * iPhone autofill) still signs in. Remove once production's auth settings show mailer_otp_length 8.
 */
export const OLD_CODE_LENGTH = 6;
/** Supabase lets one email ask for a new code once a minute. */
export const RESEND_SECONDS = 60;
/**
 * F-06: each code comes out of a small shared email allowance, so each resend in one sign-in waits
 * longer: 1 minute after the first code, then 2, then 5 from then on.
 */
export const RESEND_STEPS_SECONDS = [RESEND_SECONDS, 120, 300];
/** How long a code works. Must match the Email OTP expiry in Supabase Auth settings. */
export const CODE_MINUTES = 10;

/** Opens the season join page. /join/2027 moves into v2 with G-14; until then it is on the website. */
// EVENTS (onboarding): the join page on this same site, so staging and previews stay on their own copy.
export const JOIN_URL = '/join/2027';

const EMAIL_KEY = 'wmt.signin.email';
const SENT_AT_KEY = 'wmt.signin.sent_at';
const SENDS_KEY = 'wmt.signin.sends';
const RESEND_AT_KEY = 'wmt.signin.resend_at';
const REST_KEY = 'wmt.signin.email_rest';

/** EMAIL-LIMIT: nothing was sent, and a minute won't help, so it never says "check your email" or "try again in a minute". */
export const EMAIL_REFUSED =
  'We can’t send codes by email right now, so no code is on its way. Continue with Google: it needs no code. No Google account? Try your email again tomorrow.';
/** How long the email button rests after a refusal: each refused try uses up the hour's allowance too. */
export const EMAIL_REST_MINUTES = 60;

type Rest = { until: number; /** The refused address, or null once a second one was refused too. */ address: string | null };

function rest(now: number): Rest | null {
  try {
    const saved = JSON.parse(session()?.getItem(REST_KEY) ?? 'null') as Rest | null;
    return saved && saved.until > now ? saved : null;
  } catch {
    return null;
  }
}

/**
 * The mail service refused: remember it in this tab. The first refusal may be about that one address (a typo), so
 * another may still try once. Refused twice, it's the service, and email rests for every address.
 */
export function restEmail(address: string, now = Date.now()): void {
  const before = rest(now);
  const next: Rest = { until: now + EMAIL_REST_MINUTES * 60_000, address: before && before.address !== address ? null : address };
  try {
    session()?.setItem(REST_KEY, JSON.stringify(next));
  } catch {
    // Storage off: the message still shows, and the button stays usable.
  }
}

export function emailResting(address: string, now = Date.now()): boolean {
  const saved = rest(now);
  return Boolean(saved && (saved.address === null || saved.address === address));
}

/**
 * NEWEST-CODE: each new code stops the one before it, so once a second was asked for, the first email's code can never
 * work, however late it arrives. "Send a new code" would only stop the next one too.
 */
export const NEW_CODE_SENT = 'A new code is on its way. Use that one: the last code has stopped working.';
export const NEWEST_CODE_ONLY = 'That code doesn’t work. Only the code in the newest email does, and it can take a few minutes to arrive.';

/** GOOGLE-FIRST (Muheez, 29 Dec): a code this late gets a message that says what to do, with Google beside it. */
export const LATE_SECONDS = 60;
export const CODE_LATE = 'Code not here yet? It can take a few minutes, and it may be in Spam.';
/** Over the button. The same email matters: another Google account is another person to WMT. */
export const GOOGLE_INSTEAD = 'Or use the Google account with this same email. It needs no code.';

export function signInMessage(error: unknown): string {
  const kind = error instanceof SignInError ? error.kind : 'unknown';
  switch (kind) {
    case 'wait': {
      const seconds = error instanceof SignInError ? error.retryAfter : undefined;
      return seconds
        ? `A code was sent moments ago. You can ask again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`
        : 'A code was sent moments ago. Wait a minute, then try again.';
    }
    case 'email-capacity':
      return 'We can’t send sign-in emails right now. Continue with Google, or try again in an hour.';
    case 'email-refused':
      return EMAIL_REFUSED;
    case 'rate-limited':
      return 'Too many codes asked for. Continue with Google, or wait a minute and try again.';
    case 'bad-code':
      return 'That code is wrong or has expired. Check the email, or send a new code.';
    case 'captcha':
      return 'We couldn’t check this browser just now. Try again, or continue with Google.';
    case 'network':
      return 'No connection. Check your internet and try again.';
    default:
      return 'Something went wrong. Please try again.';
  }
}

/**
 * The message for a failed "send me a code". A server failure (often a 504) may still have sent the code,
 * so it says to check email first, and offers Google, which needs no email (F-06, $0 plan).
 */
export function sendCodeMessage(error: unknown): string {
  const kind = error instanceof SignInError ? error.kind : 'unknown';
  if (kind === 'unknown') {
    return 'We couldn’t confirm a code was sent. Check your email, continue with Google, or try again in a minute.';
  }
  return signInMessage(error);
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

export type PendingEmail = { email: string; sentAt: number; /** When "Send it again" opens. */ resendAt: number; /** Codes asked for so far. */ sends: number };

/**
 * Records a code just sent. Another code for the same address in this tab counts as a resend and waits
 * longer before the next one (RESEND_STEPS_SECONDS); a new address starts again at 1 minute.
 */
export function savePendingEmail(email: string, sentAt = Date.now()): PendingEmail {
  let sends = 1;
  try {
    const store = session();
    if (store?.getItem(EMAIL_KEY) === email) sends = Math.max(1, Number(store.getItem(SENDS_KEY) ?? 0)) + 1;
  } catch {
    // Storage off: treat it as the first code.
  }
  const step = RESEND_STEPS_SECONDS[Math.min(sends, RESEND_STEPS_SECONDS.length) - 1] ?? RESEND_SECONDS;
  const resendAt = sentAt + step * 1000;
  try {
    session()?.setItem(EMAIL_KEY, email);
    session()?.setItem(SENT_AT_KEY, String(sentAt));
    session()?.setItem(SENDS_KEY, String(sends));
    session()?.setItem(RESEND_AT_KEY, String(resendAt));
  } catch {
    // The code screen also works from React state.
  }
  return { email, sentAt, resendAt, sends };
}

/** Supabase said this address must wait: hold "Send it again" until then. */
export function holdResendUntil(resendAt: number): void {
  try {
    session()?.setItem(RESEND_AT_KEY, String(resendAt));
  } catch {
    // React state still holds it.
  }
}

export function pendingEmail(): PendingEmail | null {
  try {
    const email = session()?.getItem(EMAIL_KEY);
    const sentAt = Number(session()?.getItem(SENT_AT_KEY) ?? 0);
    const stored = Number(session()?.getItem(RESEND_AT_KEY) ?? 0);
    const sends = Math.max(1, Number(session()?.getItem(SENDS_KEY) ?? 1));
    return email ? { email, sentAt, resendAt: stored || sentAt + RESEND_SECONDS * 1000, sends } : null;
  } catch {
    return null;
  }
}

export function clearPendingEmail(): void {
  try {
    session()?.removeItem(EMAIL_KEY);
    session()?.removeItem(SENT_AT_KEY);
    session()?.removeItem(SENDS_KEY);
    session()?.removeItem(RESEND_AT_KEY);
  } catch {
    // Nothing to clear.
  }
}
