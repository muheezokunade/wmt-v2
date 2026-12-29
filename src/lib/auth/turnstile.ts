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
 *
 * P1 (Muheez's phones, 15 Dec): "Send me a code" was slow because the script was loaded and the check
 * run only after the tap (2 s for the script alone on slow 4G, then the check, then Supabase). The
 * sign-in screen now calls prepareCaptcha() when it opens, so the token is usually ready by the time
 * the member has typed her email, and a click Cloudflare asks for happens then, not after the tap.
 * Same site key, same Managed check, one token per code request: nothing about the check is weaker.
 */

type TurnstileApi = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
  reset?: (id: string) => void;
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

/** A token is good for 300 s at Cloudflare; use a prepared one only well inside that. */
export const FRESH_MS = 270_000;

/** A check that has run this long without asking for a tick has hung (a phone that slept, a dropped connection). */
export const STUCK_MS = 30_000;

/** Told to the screen when Cloudflare wants a click, and again once it's done. */
export const INTERACTIVE_EVENT = 'wmt:turnstile-interactive';
function announce(needed: boolean) {
  window.dispatchEvent(new CustomEvent(INTERACTIVE_EVENT, { detail: { needed } }));
}
const interactiveCallbacks = {
  'before-interactive-callback': () => announce(true),
  'after-interactive-callback': () => announce(false),
};

/**
 * Where the check's box goes. A member (21 Dec) waited on "Sending…" because the box was pinned to the
 * bottom of the screen, below the fold. A screen that has a [data-turnstile-anchor] (sign-in: just under
 * the email, above the button) gets the box there, in the page; otherwise the bottom of the screen.
 */
function makeSlot(): HTMLElement {
  const slot = document.createElement('div');
  slot.setAttribute('data-turnstile-slot', '');
  const anchor = document.querySelector<HTMLElement>('[data-turnstile-anchor]');
  if (anchor) {
    anchor.appendChild(slot);
  } else {
    slot.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:1000';
    document.body.appendChild(slot);
  }
  return slot;
}

type Waiter = { resolve: (token: string) => void; reject: (error: Error) => void };
/** `since`: when the check that is running now began, or null when none is. `asking`: it's waiting for the member's tick. */
type Warm = { api: TurnstileApi; id: string; slot: HTMLElement; ready: { token: string; at: number } | null; waiters: Waiter[]; since: number | null; asking: boolean };
let warm: Warm | null = null;

/** Ask Cloudflare for the next token. */
function checkAgain(w: Warm) {
  try {
    w.api.reset?.(w.id);
    w.since = Date.now();
  } catch {
    // Cloudflare refreshes it on its own.
  }
}

function dropWarm(why: string) {
  if (!warm) return;
  const w = warm;
  warm = null;
  try {
    w.api.remove(w.id);
  } catch {
    // Already gone.
  }
  w.slot.remove();
  announce(false);
  for (const waiter of w.waiters.splice(0)) waiter.reject(new Error(`turnstile: ${why}`));
}

/**
 * Start the Turnstile check as soon as the sign-in screen opens, so a token is ready before the tap.
 * Returns the screen's cleanup. Does nothing when this build has no site key. Failures are quiet:
 * captchaToken() then falls back to checking on the tap, as before.
 */
export function prepareCaptcha(): () => void {
  const sitekey = turnstileSiteKey();
  if (!sitekey || warm) return () => undefined;
  let cancelled = false;
  loadTurnstile()
    .then((api) => {
      if (cancelled || warm) return;
      const slot = makeSlot();
      const state: Warm = { api, id: '', slot, ready: null, waiters: [], since: Date.now(), asking: false };
      const deliver = (token: string) => {
        state.since = null;
        const waiter = state.waiters.shift();
        if (waiter) {
          waiter.resolve(token);
          checkAgain(state);
        } else {
          state.ready = { token, at: Date.now() };
        }
      };
      try {
        state.id = api.render(slot, {
          sitekey,
          action: 'sign-in-code',
          appearance: 'interaction-only',
          'refresh-expired': 'auto',
          'before-interactive-callback': () => {
            state.asking = true;
            announce(true);
          },
          'after-interactive-callback': () => {
            state.asking = false;
            announce(false);
          },
          callback: deliver,
          'expired-callback': () => {
            state.ready = null;
            state.since = null; // the phone may have slept: the tap asks again
          },
          'error-callback': () => {
            state.ready = null;
            if (warm === state) dropWarm('check failed');
          },
          'timeout-callback': () => {
            state.ready = null;
            state.since = null;
          },
        });
        warm = state;
      } catch {
        slot.remove();
      }
    })
    .catch(() => undefined);
  return () => {
    cancelled = true;
    dropWarm('left the screen');
  };
}

/**
 * A fresh one-use Turnstile token for one code request, or undefined when this build has no site key.
 * Uses the token prepareCaptcha() got ready, or waits for the check it already started; otherwise
 * checks now. Rejects (with a plain Error) when Cloudflare can't be reached or the check fails.
 */
export async function captchaToken(action = 'sign-in-code'): Promise<string | undefined> {
  const sitekey = turnstileSiteKey();
  if (!sitekey) return undefined;
  // The prepared check is the sign-in screen's (its action is sign-in-code); other forms check on the tap.
  if (warm && action === 'sign-in-code') {
    const w = warm;
    if (w.ready && Date.now() - w.ready.at < FRESH_MS) {
      const { token } = w.ready;
      w.ready = null;
      checkAgain(w); // the next token, for a resend or a retry
      return token;
    }
    w.ready = null;
    return new Promise<string>((resolve, reject) => {
      let hung = 0;
      const stop = () => {
        window.clearTimeout(timer);
        window.clearTimeout(hung);
      };
      const timer = window.setTimeout(() => {
        stop();
        w.waiters = w.waiters.filter((x) => x !== waiter);
        reject(new Error('turnstile: timed out'));
      }, WAIT_MS);
      const waiter: Waiter = {
        resolve: (token) => {
          stop();
          resolve(token);
        },
        reject: (error) => {
          stop();
          reject(error);
        },
      };
      w.waiters.push(waiter);
      // CODE-WAIT (Muheez, 29 Dec: "sending" for about 40 seconds): a reset here threw away the check that was already
      // running and began again from nothing. Ask for a new one only when none is running, or it has hung.
      if (w.since === null || (!w.asking && Date.now() - w.since > STUCK_MS)) checkAgain(w);
      // The check may hang after the tap too (Claude 4's read): ask once more when it has run too long, instead of waiting it out.
      const since = w.since ?? Date.now();
      hung = window.setTimeout(() => {
        if (warm === w && w.since === since && !w.asking) checkAgain(w);
      }, Math.max(0, since + STUCK_MS - Date.now()));
    });
  }
  const api = await loadTurnstile();
  // Tapped while the script was still loading: the screen's own check has begun by now, so wait for that one.
  if (warm && action === 'sign-in-code') return captchaToken(action);
  return new Promise<string>((resolve, reject) => {
    const slot = makeSlot();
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
      announce(false);
      fn();
    };
    const fail = (why: string) => finish(() => reject(new Error(`turnstile: ${why}`)));
    const timer = window.setTimeout(() => fail('timed out'), WAIT_MS);
    try {
      id = api.render(slot, {
        sitekey,
        action,
        appearance: 'interaction-only',
        ...interactiveCallbacks,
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

/**
 * TURNSTILE-JOIN (#27, 23 Dec): the Join page and event sign-ups. BUILT SWITCHED OFF: a token is asked for only when
 * this build has the site key AND the GitHub variable JOIN_TURNSTILE is "on" (VITE_JOIN_TURNSTILE). The registration
 * Worker checks it only with its own switch on too (workers/registration/src/robot.ts); the app is switched on first.
 */
export function joinRobotCheckOn() {
  return import.meta.env.VITE_JOIN_TURNSTILE === 'on' && !!turnstileSiteKey();
}

/** A one-use token for one sign-up, or undefined when the check is off. Rejects when Cloudflare can't check the browser. */
export async function joinRobotToken(action: 'join' | 'event'): Promise<string | undefined> {
  return joinRobotCheckOn() ? captchaToken(action) : undefined;
}
