/**
 * TODAY-ROOM (Reviewer, #830 27 Dec): the sign-in client brings passkeys (WebAuthn) and sign-in with an Ethereum wallet,
 * about 13 KB before compression that Today loaded and this app never uses: members sign in with an emailed code, and admins
 * add an authenticator app (TOTP, lib/auth/mfa.ts). vite.config.ts puts this in their place, inside @supabase/auth-js only.
 * To use one of them, take it out of `unusedAuth` there: until then, calling it says so.
 */
const off = (part: string): never => {
  throw new Error(`Supabase ${part} is left out of this app's build: see src/lib/authUnused.ts`);
};

// lib/webauthn: GoTrueClient builds the MFA API with `new WebAuthnApi(this)` and checks support; nothing else runs unless a
// passkey factor is used.
export class WebAuthnApi {
  // Built with the client (new WebAuthnApi(this)); nothing happens until a passkey is asked for.
  enroll(): never { return off('passkeys'); }
  challenge(): never { return off('passkeys'); }
  verify(): never { return off('passkeys'); }
  authenticate(): never { return off('passkeys'); }
  register(): never { return off('passkeys'); }
}
export const webAuthnAbortService = { createNewAbortSignal: (): never => off('passkeys'), cancelCeremony: (): void => undefined };
export const browserSupportsWebAuthn = (): boolean => false;
export const createCredential = (): never => off('passkeys');
export const getCredential = (): never => off('passkeys');
export const deserializeCredentialCreationOptions = (): never => off('passkeys');
export const deserializeCredentialRequestOptions = (): never => off('passkeys');
export const serializeCredentialCreationResponse = (): never => off('passkeys');
export const serializeCredentialRequestResponse = (): never => off('passkeys');

// lib/web3/ethereum: only signInWithWeb3 uses these.
export const createSiweMessage = (): never => off('wallet sign-in');
export const fromHex = (): never => off('wallet sign-in');
export const getAddress = (): never => off('wallet sign-in');
export const toHex = (): never => off('wallet sign-in');
