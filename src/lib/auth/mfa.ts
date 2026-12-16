import { supabase } from '../supabase';

/**
 * F-10 (#263): owners and admins pass a second step (an authenticator app, TOTP) before admin
 * pages and admin actions. The database treats an owner or admin whose session is only aal1 as a
 * member (private.has_role); these helpers let the admin pages move the session to aal2.
 */
export type Assurance = 'aal1' | 'aal2';
export type TotpSetup = { factorId: string; qrCode: string; secret: string };

export class MfaError extends Error {}

function failed(error: { message?: string } | null): never {
  throw new MfaError(error?.message || 'two_step_failed');
}

/** The current session's level: aal2 once a second factor was passed in this session. */
export async function assuranceLevel(): Promise<Assurance> {
  const { data, error } = await supabase().auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) failed(error);
  return data?.currentLevel === 'aal2' ? 'aal2' : 'aal1';
}

/** The verified authenticator app factor, if the person set one up already. */
export async function verifiedTotpFactor(): Promise<string | null> {
  const { data, error } = await supabase().auth.mfa.listFactors();
  if (error) failed(error);
  return data?.totp.find((factor) => factor.status === 'verified')?.id ?? null;
}

/** Starts setting up an authenticator app: the QR code and the key to type by hand. */
export async function startTotpSetup(): Promise<TotpSetup> {
  const auth = supabase().auth;
  // A setup that was started and never finished blocks a new one with the same name: drop it.
  const listed = await auth.mfa.listFactors();
  for (const factor of listed.data?.all ?? []) {
    if (factor.factor_type === 'totp' && factor.status === 'unverified') await auth.mfa.unenroll({ factorId: factor.id });
  }
  const { data, error } = await auth.mfa.enroll({ factorType: 'totp', friendlyName: 'WMT admin' });
  if (error || !data || data.type !== 'totp') failed(error);
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

/** Checks a 6-digit code from the authenticator app; on success the session becomes aal2. */
export async function verifyTotp(factorId: string, code: string): Promise<void> {
  const { error } = await supabase().auth.mfa.challengeAndVerify({ factorId, code });
  if (error) failed(error);
}
