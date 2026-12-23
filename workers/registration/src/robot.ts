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
 *   unchecked  Cloudflare couldn't be reached (an outage of theirs). The sign-up goes ahead, as it would with the
 *              check off: a robot can't cause their outage, and the per-address limit is still in front.
 */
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
  if (!response.ok) return 'unchecked';
  const result = (await response.json().catch(() => null)) as { success?: unknown; hostname?: unknown; action?: unknown; 'error-codes'?: unknown } | null;
  if (!result) return 'unchecked';
  // Cloudflare's own fault, not the browser's: treat like an outage.
  if (Array.isArray(result['error-codes']) && result['error-codes'].includes('internal-error')) return 'unchecked';
  return result.success === true && ourHost(env, result.hostname) && result.action === action ? 'pass' : 'fail';
}
