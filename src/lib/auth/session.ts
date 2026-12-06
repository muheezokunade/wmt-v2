import type { AuthError as SupabaseAuthError, Session } from '@supabase/supabase-js';
import { supabase } from '../supabase';
import { setRemember } from './storage';

/**
 * Sign-in for the whole app (F-06): a 6-digit email code or Google (07 C20, DEC-06).
 * Every call to Supabase Auth is in this folder, so sign-in can be swapped without
 * touching screens (F-11, 01 Engineering Design 5.5 and DEC-07).
 */

export type AuthUser = { id: string; email: string | null };

export type AuthFailure = 'rate-limited' | 'bad-code' | 'network' | 'unknown';

/** A sign-in failure the screens can word for members, without knowing about Supabase. */
export class SignInError extends Error {
  readonly kind: AuthFailure;
  constructor(kind: AuthFailure, message: string) {
    super(message);
    this.kind = kind;
    this.name = 'SignInError';
  }
}

function toSignInError(error: SupabaseAuthError | Error): SignInError {
  const code = 'code' in error ? String(error.code ?? '') : '';
  const status = 'status' in error ? Number(error.status) : 0;
  if (status === 429 || code.startsWith('over_')) return new SignInError('rate-limited', error.message);
  if (code === 'otp_expired' || code === 'otp_disabled' || /token has expired|invalid/i.test(error.message)) {
    return new SignInError('bad-code', error.message);
  }
  if (error.name === 'AuthRetryableFetchError' || /fetch|network/i.test(error.message)) {
    return new SignInError('network', error.message);
  }
  return new SignInError('unknown', error.message);
}

export function toAuthUser(session: Session | null): AuthUser | null {
  return session ? { id: session.user.id, email: session.user.email ?? null } : null;
}

/** Emails a 6-digit code. Creates the account on first use. */
export async function sendCode(email: string): Promise<void> {
  const { error } = await supabase().auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  if (error) throw toSignInError(error);
}

export async function verifyCode(email: string, code: string, remember: boolean): Promise<void> {
  setRemember(remember);
  const { error } = await supabase().auth.verifyOtp({ email, token: code, type: 'email' });
  if (error) throw toSignInError(error);
}

/** Leaves the app for Google; Google sends the member back to /auth/callback. */
export async function signInWithGoogle(): Promise<void> {
  setRemember(true);
  const { error } = await supabase().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${window.location.origin}/auth/callback` },
  });
  if (error) throw toSignInError(error);
}

export async function signOut(): Promise<void> {
  setRemember(false);
  await supabase().auth.signOut();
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

/**
 * Calls back with the signed-in user (or null) at once (Supabase's INITIAL_SESSION event)
 * and on every change. Returns an unsubscribe.
 */
export function watchUser(callback: (user: AuthUser | null) => void): () => void {
  const { data } = supabase().auth.onAuthStateChange((_event, session) => callback(toAuthUser(session)));
  return () => data.subscription.unsubscribe();
}

/** An error Supabase put in the address after a failed Google sign-in, if any. */
export function callbackError(search: string, hash: string): string | null {
  const params = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
  return params.get('error_description') ?? hashParams.get('error_description');
}
