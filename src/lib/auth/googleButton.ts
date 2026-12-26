/**
 * B-17 route D (Muheez, 18 Dec): Google's own "Sign in with Google" button. Google hands the app an ID token, and
 * the app gives it to Supabase (session.ts, signInWithGoogleIdToken), so the member never goes through
 * <project>.supabase.co and Google shows our own address. docs/runbooks/sign-in-address.md has the plan.
 *
 * Off unless the build sets VITE_GOOGLE_BUTTON=true and a web client ID (deploy.yml: GOOGLE_BUTTON_ON for production,
 * GOOGLE_BUTTON_TEST_BRANCH for one test preview). Off, or when Google's script doesn't load, the sign-in page keeps
 * today's "Continue with Google" button (the redirect through Supabase).
 */

/** The address of Google's script. public/_headers allows it only in builds with the button on (csp.ts). */
export const GOOGLE_SCRIPT = 'https://accounts.google.com/gsi/client';

/** How long the sign-in page waits for Google's script before it settles on today's button. */
export const SCRIPT_WAIT_MS = 6000;

export type GoogleCredential = { credential?: string };
export type GoogleIdConfig = {
  client_id: string;
  nonce: string;
  callback: (response: GoogleCredential) => void;
  ux_mode?: 'popup' | 'redirect';
  itp_support?: boolean;
  use_fedcm_for_button?: boolean;
  context?: 'signin' | 'signup' | 'use';
};
export type GoogleId = {
  initialize: (config: GoogleIdConfig) => void;
  renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
};
type WithGoogle = { google?: { accounts?: { id?: GoogleId } } };

type Env = { VITE_GOOGLE_BUTTON?: string; VITE_GOOGLE_CLIENT_ID?: string };

/** The web client ID, when this build has the button switched on and a client ID that looks like Google's. */
// ONE-RELEASE: the two variables by name. The whole import.meta.env would put every VITE_ value in the bundle, the
// commit included, and rename the app's files on every commit.
export function googleClientId(env: Env = { VITE_GOOGLE_BUTTON: import.meta.env.VITE_GOOGLE_BUTTON, VITE_GOOGLE_CLIENT_ID: import.meta.env.VITE_GOOGLE_CLIENT_ID }): string | null {
  const id = env.VITE_GOOGLE_CLIENT_ID?.trim() ?? '';
  return env.VITE_GOOGLE_BUTTON === 'true' && /^[\w-]+\.apps\.googleusercontent\.com$/.test(id) ? id : null;
}

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

/**
 * A fresh nonce for one sign-in attempt. Google puts `hashed` (SHA-256, hex) in the ID token; Supabase gets `raw`,
 * hashes it itself and checks they match, so a token taken from another attempt can't be replayed here.
 */
export async function makeNonce(cryptoApi: Crypto = globalThis.crypto): Promise<{ raw: string; hashed: string }> {
  const raw = btoa(String.fromCharCode(...cryptoApi.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const hashed = hex(await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode(raw)));
  return { raw, hashed };
}

let loading: Promise<GoogleId> | null = null;

/** Google's script, once per page. Rejects when it's blocked, fails or is too slow: the caller keeps today's button. */
export function loadGoogleScript(timeoutMs = SCRIPT_WAIT_MS, doc: Document = document, win: Window & WithGoogle = window): Promise<GoogleId> {
  const ready = () => win.google?.accounts?.id;
  const now = ready();
  if (now) return Promise.resolve(now);
  if (loading) return loading;
  loading = new Promise<GoogleId>((resolve, reject) => {
    const script = doc.createElement('script');
    const fail = (why: string) => {
      window.clearTimeout(timer);
      script.remove();
      loading = null;
      reject(new Error(why));
    };
    const timer = window.setTimeout(() => fail('google_script_timeout'), timeoutMs);
    script.src = GOOGLE_SCRIPT;
    script.async = true;
    script.onload = () => {
      const id = ready();
      if (!id) { fail('google_script_empty'); return; }
      window.clearTimeout(timer);
      resolve(id);
    };
    script.onerror = () => fail('google_script_blocked');
    doc.head.appendChild(script);
  });
  return loading;
}

/** For tests: forget a script load in progress. */
export function resetGoogleScript(): void {
  loading = null;
}
