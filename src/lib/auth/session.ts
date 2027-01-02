import type { AuthError as SupabaseAuthError, Session } from '@supabase/supabase-js';
import { clearDraft, sendBeforeLeaving } from '../journalQueue';
import { forgetGoalDrafts } from '../goalDrafts';
import { doneLeaving, stopPushEverywhere, stopPushHere } from '../pushOff';
import { isSignInSaved, supabase } from '../supabase';
import { letSignInGo } from './fetch';
import { endsWithTheApp, savedUserId, setStaySignedIn } from './storage';
import { captchaToken } from './turnstile';
import { forgetMovedHere } from '../movedHere';
import { forgetPlace } from '../prayerPlaceMemory';

/**
 * Sign-in for the whole app (F-06): an 8-digit email code or Google (07 C20, DEC-06).
 * Every call to Supabase Auth is in this folder, so sign-in can be swapped without
 * touching screens (F-11, 01 Engineering Design 5.5 and DEC-07).
 */

export type AuthUser = { id: string; email: string | null };

/**
 * - 'wait': this address asked for a code moments ago; `retryAfter` says how many seconds are left.
 * - 'email-capacity': the project's sign-in email allowance is used up for now (F-06: Supabase Auth's
 *   hourly budget). Google still works.
 * - 'email-refused': the mail service took no more email (the free plan's daily allowance: 300 on Brevo), so no code was sent. Google works.
 * - 'rate-limited': too many requests from this connection.
 * - 'captcha': the Turnstile check (F-11) failed or couldn't load, so no code was asked for.
 */
export type AuthFailure = 'wait' | 'email-capacity' | 'email-refused' | 'rate-limited' | 'bad-code' | 'captcha' | 'network' | 'unknown';

/** A sign-in failure the screens can word for members, without knowing about Supabase. */
export class SignInError extends Error {
  readonly kind: AuthFailure;
  /** For 'wait': seconds until this address can ask again. */
  readonly retryAfter?: number;
  constructor(kind: AuthFailure, message: string, retryAfter?: number) {
    super(message);
    this.kind = kind;
    this.name = 'SignInError';
    if (retryAfter !== undefined) this.retryAfter = retryAfter;
  }
}

function toSignInError(error: SupabaseAuthError | Error): SignInError {
  const code = 'code' in error ? String(error.code ?? '') : '';
  const status = 'status' in error ? Number(error.status) : 0;
  if (code === 'captcha_failed' || /captcha/i.test(error.message)) {
    return new SignInError('captcha', error.message);
  }
  if (status === 429 || code.startsWith('over_')) {
    const after = /after (\d+) seconds?/i.exec(error.message);
    if (after) return new SignInError('wait', error.message, Number(after[1]));
    if (code === 'over_email_send_rate_limit' || /email rate limit/i.test(error.message)) {
      return new SignInError('email-capacity', error.message);
    }
    return new SignInError('rate-limited', error.message);
  }
  if (code === 'otp_expired' || code === 'otp_disabled' || /token has expired|invalid/i.test(error.message)) {
    return new SignInError('bad-code', error.message);
  }
  // EMAIL-LIMIT: Auth's own words when the mail service refuses ("Error sending confirmation email", or "magic link").
  // Auth undoes the whole request then, so nothing was sent.
  if (/^error sending .*email/i.test(error.message)) return new SignInError('email-refused', error.message);
  // supabase-js calls every 5xx a retryable fetch error too. With a status the server did answer, so it isn't the member's
  // connection: saying "No connection" there was untrue, and hid that a 504 may still have sent the code (F-06).
  if (!status && (error.name === 'AuthRetryableFetchError' || /fetch|network/i.test(error.message))) {
    return new SignInError('network', error.message);
  }
  return new SignInError('unknown', error.message);
}

export function toAuthUser(session: Session | null): AuthUser | null {
  return session ? { id: session.user.id, email: session.user.email ?? null } : null;
}

/** Pauses before each automatic retry of a code email (F-06). */
const SEND_RETRY_MS = [1000, 3000];

/**
 * Worth one more try only when the request certainly never reached Auth: a dropped connection with no
 * HTTP status. A 5xx (and the 502, 503 or 504 that supabase-js also calls AuthRetryableFetchError) may
 * come after Auth already sent the email, so a retry would spend a second one or hit the resend limit.
 */
function retryable(error: SupabaseAuthError | Error): boolean {
  const status = 'status' in error ? Number(error.status) : 0;
  return error.name === 'AuthRetryableFetchError' && !status;
}

/**
 * Emails an 8-digit code (A-07). Creates the account on first use. Retries a dropped connection twice.
 * F-11: each request carries a fresh Turnstile token when this build has a site key (tokens are one-use).
 */
export async function sendCode(email: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    let token: string | undefined;
    try {
      token = await captchaToken();
    } catch (err) {
      throw new SignInError('captcha', err instanceof Error ? err.message : 'turnstile failed');
    }
    const options = token ? { shouldCreateUser: true, captchaToken: token } : { shouldCreateUser: true };
    const { error } = await supabase().auth.signInWithOtp({ email, options });
    if (!error) return;
    if (attempt >= SEND_RETRY_MS.length || !retryable(error)) throw toSignInError(error);
    await new Promise((resolve) => setTimeout(resolve, SEND_RETRY_MS[attempt]));
  }
}

export async function verifyCode(email: string, code: string, stay: boolean): Promise<void> {
  setStaySignedIn(stay);
  const { error } = await supabase().auth.verifyOtp({ email, token: code, type: 'email' });
  if (error) throw toSignInError(error);
}

const GOOGLE_STARTED = 'wmt.google-sign-in-started';

/**
 * Leaves the app for Google; Google sends the member back to /auth/callback. With a Gmail address, Google opens on that
 * account, so someone with several doesn't pick another by mistake. Any other address may have no Google account: Google
 * shows its list instead of taking the one account the browser already has.
 */
export async function signInWithGoogle(email?: string): Promise<void> {
  setStaySignedIn(true);
  // So the callback can tell a Google sign-in from an email link (#27 item 7).
  try {
    window.sessionStorage.setItem(GOOGLE_STARTED, String(Date.now()));
  } catch {
    // Storage off: the callback falls back to the error itself.
  }
  const { error } = await supabase().auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/auth/callback`,
      ...(email ? { queryParams: /@(gmail|googlemail)\.com$/i.test(email) ? { login_hint: email } : { prompt: 'select_account' } } : {}),
    },
  });
  if (error) throw toSignInError(error);
}

/**
 * B-17 route D: Google's own button gave us an ID token for this attempt's nonce. Supabase checks it against our web
 * client ID and the raw nonce, and signs in the same member as the redirect would (Supabase matches Google's account
 * ID, not the route). Stays signed in, like today's Google sign-in.
 */
export async function signInWithGoogleIdToken(token: string, nonce: string): Promise<void> {
  setStaySignedIn(true);
  const { error } = await supabase().auth.signInWithIdToken({ provider: 'google', token, nonce });
  if (error) throw toSignInError(error);
}

/** How long signing out waits for a refresh. Without one, the client can't tell Supabase that this sign-in has ended. */
export const LEAVE_MS = 5000;

/**
 * Whether the sign-out under way was chosen. A session that ran out brings the person back to their page; someone who
 * chose to leave may be handing the phone over, so the next to sign in starts on Today. True until the sign-in page opens.
 */
let chosen = false;
export const leftByChoice = () => chosen;
/** TEN-MINUTES: a voice note kept on this phone (lib/keptNote) goes with whoever recorded it. */
function forgetVoiceNotes(): void {
  try { indexedDB.deleteDatabase('wmt-voice'); } catch { /* nothing is kept here */ }
}
export const leavingDone = () => { chosen = false; };

/**
 * Ends the sign-in on this device only (Muheez, 17 Dec: "like Instagram"); other devices stay signed in. If Supabase
 * can't be reached it still ends here: the session is removed, though its record at Supabase stays.
 * With an old access token the client first tries to refresh it, for up to 30 seconds. That is cut short: at once
 * when the phone says it's offline, otherwise after a few seconds.
 * SESS-01b: notifications stop on this device too, first, while the sign-in can still say so.
 * JOURNAL-OWNER: what they wrote and couldn't send gets one more try. On a shared phone ("Stay signed in" off) their
 * draft goes too. KEEP-GOAL: a goal they hadn't saved goes on any phone.
 */
export async function signOut(): Promise<void> {
  const leaving = savedUserId();
  const shared = endsWithTheApp();
  if (leaving) await sendBeforeLeaving(leaving);
  if (!navigator.onLine) letSignInGo(true);
  const enough = window.setTimeout(() => letSignInGo(true), LEAVE_MS);
  try {
    await stopPushHere();
    chosen = true;
    await supabase().auth.signOut({ scope: 'local' });
  } catch (error) {
    chosen = false;
    throw error;
  } finally {
    window.clearTimeout(enough);
    doneLeaving();
    letSignInGo(false);
  }
  if (leaving && shared) clearDraft(leaving);
  if (leaving) forgetGoalDrafts(leaving);
  if (leaving) forgetPlace(leaving);   // PRAYER-STILL: a shared phone never uses the last person's place
  if (leaving && import.meta.env.VITE_ADHKAAR === 'true') window.localStorage.removeItem('wmt.adhkaar.' + leaving);   // ADHKAAR: private to them
  forgetVoiceNotes();
  setStaySignedIn(true);
}

/**
 * Ends every sign-in this member has, on every device, for a lost or shared phone. Only Supabase can do that, so when
 * it can't be reached this throws and nothing changes: the member must not think the other phone is signed out.
 * SESS-01b: notifications stop on all of them in the same step, even before the other devices next open the app.
 */
export async function signOutEverywhere(): Promise<void> {
  if (!navigator.onLine) throw new SignInError('network', 'offline');
  const leaving = savedUserId();
  const shared = endsWithTheApp();
  if (leaving) await sendBeforeLeaving(leaving);
  try {
    const putPushBack = await stopPushEverywhere().catch((error: unknown) => { throw new SignInError('network', String((error as { message?: string }).message ?? error)); });
    chosen = true;
    const { error } = await supabase().auth.signOut({ scope: 'global' });
    if (error) {
      chosen = false;
      // If the connection has gone this fails too. Then each device saves itself again when it next opens (keepPushHere).
      await putPushBack();
      throw toSignInError(error);
    }
  } finally {
    doneLeaving();
  }
  if (leaving && shared) clearDraft(leaving);
  if (leaving) forgetGoalDrafts(leaving);
  if (leaving) forgetPlace(leaving);   // PRAYER-STILL: a shared phone never uses the last person's place
  if (leaving && import.meta.env.VITE_ADHKAAR === 'true') window.localStorage.removeItem('wmt.adhkaar.' + leaving);   // ADHKAAR: private to them
  forgetVoiceNotes();
  setStaySignedIn(true);
}

/** The member's current access token, for our own Workers (they pass it to Supabase so RLS applies). */
export async function accessToken(): Promise<string | null> {
  const { data } = await supabase().auth.getSession();
  return data.session?.access_token ?? null;
}

/** A newly refreshed sign-in token, for one retry after a Worker says the stored one was refused. */
export async function freshAccessToken(): Promise<string | null> {
  const { data, error } = await supabase().auth.refreshSession();
  return error ? null : data.session?.access_token ?? null;
}

export async function currentUser(): Promise<AuthUser | null> {
  const { data } = await supabase().auth.getSession();
  return toAuthUser(data.session);
}

/** SESS-01: 'reconnecting' is a member whose sign-in is saved but couldn't be refreshed yet. They are not signed out. */
export type SessionNow = AuthUser | 'reconnecting' | null;

/** A refresh this slow gets a screen that says so, instead of a blank one. */
export const SLOW_MS = 4000;

/**
 * Calls back with the signed-in user (or null) at once (Supabase's INITIAL_SESSION event)
 * and on every change. Returns an unsubscribe.
 */
export function watchUser(callback: (now: SessionNow) => void): () => void {
  // With no connection the client keeps trying for up to 30 seconds before it says anything, then says "nobody".
  // Either way the sign-in is still saved; it is removed only when it has really ended.
  const slow = window.setTimeout(() => {
    if (isSignInSaved()) callback('reconnecting');
  }, SLOW_MS);
  const { data } = supabase().auth.onAuthStateChange((_event, session) => {
    window.clearTimeout(slow);
    if (session) forgetMovedHere();
    callback(toAuthUser(session) ?? (isSignInSaved() ? 'reconnecting' : null));
  });
  return () => {
    window.clearTimeout(slow);
    data.subscription.unsubscribe();
  };
}

/** An error Supabase put in the address after a failed Google sign-in, if any. */
export function callbackError(search: string, hash: string): string | null {
  const params = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
  return params.get('error_description') ?? hashParams.get('error_description');
}

/** Once the callback has shown its message, the next failure is judged afresh. */
export function forgetGoogleStart(): void {
  try {
    window.sessionStorage.removeItem(GOOGLE_STARTED);
  } catch {
    // Nothing to forget.
  }
}

export type CallbackFailure = {
  method: 'google' | 'email';
  /** What went wrong, in the member's words. */
  title: string;
  lead: string;
};

/**
 * Which sign-in came back with an error, and what to do next (#27 item 7, 6 Dec: every failure said
 * "Google sign-in didn't finish", even an email link opened in another browser).
 */
export function callbackFailure(search: string, hash: string, now = Date.now()): CallbackFailure {
  const params = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
  const get = (key: string) => params.get(key) ?? hashParams.get(key) ?? '';
  const description = get('error_description').toLowerCase();
  const code = get('error_code').toLowerCase();
  let started = 0;
  try {
    started = Number(window.sessionStorage.getItem(GOOGLE_STARTED) ?? 0);
  } catch {
    // No storage: decide from the error alone.
  }
  const google = (started > 0 && now - started < 30 * 60_000) || description.includes('external') || description.includes('provider');
  if (google) {
    return description.includes('exchange external code') || code === 'unexpected_failure'
      ? {
          method: 'google',
          title: 'Google sign-in isn’t working right now',
          lead: 'This is on our side, not your account. Sign in with a code sent to your email instead.',
        }
      : {
          method: 'google',
          title: 'Google sign-in didn’t finish',
          lead: 'Nothing was changed. Try Google again, or sign in with a code sent to your email.',
        };
  }
  if (code === 'otp_expired' || description.includes('expired')) {
    return { method: 'email', title: 'That sign-in link has expired', lead: 'Ask for a new code on the sign-in page. Codes work for 10 minutes.' };
  }
  return {
    method: 'email',
    title: 'That email link didn’t sign you in',
    lead: 'Links only work in the browser you asked from. Go back and sign in with the 8-digit code from your email instead.',
  };
}
