/**
 * F-11 (Muheez, 13 Dec): Cloudflare Turnstile in front of "send me a code", so a script can't make
 * Supabase Auth send sign-in emails in bulk (each one comes out of the small shared email allowance).
 *
 * Supabase Auth checks the token itself (Authentication > Attack Protection, provider Turnstile).
 * The site key is public and comes from the build (VITE_TURNSTILE_SITE_KEY, a GitHub variable per
 * environment). With no key the app asks for no token, which is right wherever captcha is off: local
 * development, CI and any build made before the key is added. Local and CI that want to try it use
 * Cloudflare's published test keys (docs/runbooks/turnstile.md).
 *
 * Managed mode with appearance "interaction-only": most members never see it. When Cloudflare does
 * want a click, the box shows at the bottom of the screen and goes away once it's done.
 */

type TurnstileApi = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
/** Give up waiting for Cloudflare after this long, so the screen never hangs. */
const WAIT_MS = 60_000;

/** The build's Turnstile site key, or undefined when this build doesn't use Turnstile. */
export function turnstileSiteKey(): string | undefined {
  const key = import.meta.env.VITE_TURNSTILE_SITE_KEY;
  return typeof key === 'string' && key.trim() ? key.trim() : undefined;
}

let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile: no api')));
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error('turnstile: script failed to load'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * A fresh one-use Turnstile token for one code request, or undefined when this build has no site key.
 * Rejects (with a plain Error) when Cloudflare can't be reached or the check fails.
 */
export async function captchaToken(): Promise<string | undefined> {
  const sitekey = turnstileSiteKey();
  if (!sitekey) return undefined;
  const api = await loadTurnstile();
  return new Promise<string>((resolve, reject) => {
    const slot = document.createElement('div');
    slot.setAttribute('data-turnstile-slot', '');
    slot.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:1000';
    document.body.appendChild(slot);
    let id: string | undefined;
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        if (id !== undefined) api.remove(id);
      } catch {
        // Already gone.
      }
      slot.remove();
      fn();
    };
    const fail = (why: string) => finish(() => reject(new Error(`turnstile: ${why}`)));
    const timer = window.setTimeout(() => fail('timed out'), WAIT_MS);
    try {
      id = api.render(slot, {
        sitekey,
        action: 'sign-in-code',
        appearance: 'interaction-only',
        callback: (token: string) => finish(() => resolve(token)),
        'error-callback': () => fail('check failed'),
        'expired-callback': () => fail('expired'),
        'timeout-callback': () => fail('timed out'),
      });
    } catch {
      fail('render failed');
    }
  });
}
