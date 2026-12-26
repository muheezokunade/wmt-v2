/**
 * OFFLINE: @supabase/auth-js always brings its passkey and crypto wallet code. WMT signs in with an emailed code or link, or
 * with Google, and an admin's second step is a code from an authenticator app, so none of it is ever called. vite.config.ts
 * puts these in their place when VITE_OFFLINE is on. To use a passkey, take that out: until then, calling one says so.
 *
 * The library's admin part looks unused too, and isn't: signing out goes through it.
 */
const off = (): never => {
  throw new Error("Passkeys and wallets are left out of this app's build: see src/lib/signInUnused.ts");
};

/** Made with every client, as auth.mfa.webauthn. */
export class WebAuthnApi {
  enroll = off;
  challenge = off;
  verify = off;
  authenticate = off;
  register = off;
}
export const browserSupportsWebAuthn = (): boolean => false;
export {
  off as webAuthnAbortService, off as createCredential, off as getCredential,
  off as deserializeCredentialCreationOptions, off as deserializeCredentialRequestOptions,
  off as serializeCredentialCreationResponse, off as serializeCredentialRequestResponse,
  off as createSiweMessage, off as fromHex, off as getAddress, off as toHex,
};
