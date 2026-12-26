import * as Sentry from '@sentry/cloudflare';
import type { Env } from './shared';

/**
 * TURNSTILE-JOIN (#27, Reviewer 23 Dec): the Join page and the event sign-ups get the same invisible Cloudflare check as
 * sign-in. BUILT SWITCHED OFF. It runs only when both are true:
 *   - TURNSTILE_JOIN is "on" (passed at deploy from the GitHub variable JOIN_TURNSTILE), and
 *   - TURNSTILE_SECRET is set on the Worker (Muheez's step 2 in docs/runbooks/turnstile-join-steps.md).
 * With either missing the sign-up works as before: the limit of 30 a minute per address is still in front.
 *
 *   pass       Cloudflare says this browser passed, on one of our own sites, for this form.
 *   fail       no token, a token Cloudflare refuses, or one made on another site or for another form: refused.
 *   unchecked  Cloudflare couldn't be reached (an outage of theirs), or it refused OUR secret key (a wrong paste in
 *              step 2). The sign-up goes ahead, as it would with the check off: a robot can't cause either, the
 *              per-address limit is still in front, and refusing every newcomer would be the worse fault. A refused
 *              key is also sent to Sentry at once (no address, no token), so it's fixed the same minute.
 *
 * Every result is one log line, `{"robot_check":"pass","form":"join"}`: the result and the form only, never the address
 * or the token. docs/runbooks/turnstile-join.md says how to read them.
 */
const OUR_KEY_REFUSED = ['invalid-input-secret', 'missing-input-secret'];
export type RobotResult = 'off' | 'pass' | 'fail' | 'unchecked';
export const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const PREVIEW_HOST = /^[a-z0-9-]+\.wmt-v2\.pages\.dev$/;

export function robotCheckOn(env: Env) {
  return env.TURNSTILE_JOIN === 'on' && !!env.TURNSTILE_SECRET;
}

/** The hostnames a token may come from: the allowed origins', and previews only where they're allowed. */
function ourHost(env: Env, hostname: unknown) {
  if (typeof hostname !== 'string') return false;
  const hosts = env.ALLOWED_ORIGINS.split(',').map((origin) => {
    try {
      return new URL(origin.trim()).hostname;
    } catch {
      return '';
    }
  });
  return hosts.includes(hostname) || (env.ALLOW_PREVIEW_ORIGINS === 'true' && PREVIEW_HOST.test(hostname));
}

export async function robotCheck(env: Env, token: unknown, action: 'join' | 'event', address: string, send: typeof fetch): Promise<RobotResult> {
  const result = await decide(env, token, action, address, send);
  console.log(JSON.stringify({ robot_check: result, form: action }));
  return result;
}

async function decide(env: Env, token: unknown, action: 'join' | 'event', address: string, send: typeof fetch): Promise<RobotResult> {
  if (!robotCheckOn(env)) return 'off';
  if (typeof token !== 'string' || token.length < 10 || token.length > 2048) return 'fail';
  let response: Response;
  try {
    const form = new FormData();
    form.append('secret', env.TURNSTILE_SECRET!);
    form.append('response', token);
    form.append('remoteip', address);
    response = await send(SITEVERIFY, { method: 'POST', body: form, signal: AbortSignal.timeout(5_000) });
  } catch {
    return 'unchecked';
  }
  // The codes are read whatever the status: a refused key must be heard even if Cloudflare ever sends it with a 4xx.
  const result = (await response.json().catch(() => null)) as { success?: unknown; hostname?: unknown; action?: unknown; 'error-codes'?: unknown } | null;
  if (!result) return 'unchecked';
  const codes = Array.isArray(result['error-codes']) ? result['error-codes'].filter((c): c is string => typeof c === 'string') : [];
  // Our key, not the browser: a wrong or missing TURNSTILE_SECRET must never turn every newcomer away. Loud, at once.
  const ourKey = codes.find((code) => OUR_KEY_REFUSED.includes(code));
  if (ourKey) {
    Sentry.captureMessage(`Join robot check: Cloudflare refused our secret key (${ourKey}). Sign-ups go ahead unchecked until TURNSTILE_SECRET is fixed.`, {
      level: 'error',
      fingerprint: ['turnstile-join-secret', ourKey],
    });
    return 'unchecked';
  }
  // Cloudflare's own fault, not the browser's (or an answer that isn't a verdict): treat like an outage.
  if (!response.ok || codes.includes('internal-error')) return 'unchecked';
  return result.success === true && ourHost(env, result.hostname) && result.action === action ? 'pass' : 'fail';
}
