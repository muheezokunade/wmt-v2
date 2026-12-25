import { handleEvents, isEventRoute } from './events';
import { allowedOrigin, type Env } from './shared';
import { robotCheck } from './robot';

export type { Env } from './shared';

const ROUTE = '/v1/register';
/** TURNSTILE-JOIN: the token read with a registration, kept beside it so it's never sent on to the database. */
const robotTokens = new WeakMap<object, unknown>();
const MAX_BODY_BYTES = 4_096;

async function readRegistration(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let body = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
    const data: unknown = JSON.parse(body + decoder.decode());
    if (!data || typeof data !== 'object') return null;
    const fields = data as Record<string, unknown>;
    const { season, name, email, phone, focus, friend } = fields;
    if (typeof season !== 'string' || typeof name !== 'string' || typeof email !== 'string' || typeof phone !== 'string' ||
      !Array.isArray(focus) || focus.some((value) => typeof value !== 'string')) return null;
    const input: Record<string, unknown> = { p_season: season, p_name: name, p_email: email, p_whatsapp: phone, p_focus: focus };
    // TURNSTILE-JOIN: the page's one-use token travels in the body; it never reaches the database.
    if (fields.turnstile !== undefined) robotTokens.set(input, fields.turnstile);
    // INVITE-1: a friend's code, when the page carried one. Anything that isn't a code is left out, never refused.
    if (typeof friend === 'string' && /^[A-HJ-NP-Za-hj-np-z2-9]{8}$/.test(friend)) input.p_friend = friend.toUpperCase();
    return input;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function handleRegistration(request: Request, env: Env, send = fetch): Promise<Response> {
  const origin = allowedOrigin(request, env);
  const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' });
  if (origin) headers.set('Access-Control-Allow-Origin', origin);
  const reply = (status: number, error: string) => Response.json({ error }, { status, headers });
  const path = new URL(request.url).pathname;
  if (path === '/v1/health' && request.method === 'GET') return new Response('ok', { headers });
  if (path !== ROUTE) return reply(404, 'not_found');
  if (!origin) return reply(403, 'origin_not_allowed');
  if (request.method === 'OPTIONS') {
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type');
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== 'POST') return reply(405, 'method_not_allowed');
  if (request.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    return reply(415, 'json_required');
  }

  // Cloudflare supplies the client address at the edge. It is used only as the limiter key.
  const address = request.headers.get('CF-Connecting-IP');
  if (!address || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return reply(503, 'registration_unavailable');
  try {
    if (!(await env.REGISTRATION_LIMIT.limit({ key: address })).success) {
      headers.set('Retry-After', '60');
      return reply(429, 'slow_down');
    }
    const input = await readRegistration(request);
    if (!input) return reply(400, 'invalid_registration');
    if (await robotCheck(env, robotTokens.get(input), 'join', address, send) === 'fail') return reply(403, 'robot_check');
    const key = env.SUPABASE_SERVICE_KEY;
    const upstream = await send(`${env.SUPABASE_URL}/rest/v1/rpc/register_website_season`, {
      method: 'POST',
      headers: {
        apikey: key,
        ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    });
    if (upstream.ok) return new Response(null, { status: 204, headers });
    if (upstream.status === 400) {
      // JOIN-SWITCH: the database refuses while the season is closed (space_settings.open_seasons), so an old tab can't get in.
      const refused = (await upstream.json().catch(() => null)) as { message?: unknown } | null;
      return refused?.message === 'season_unavailable' ? reply(403, 'join_closed') : reply(400, 'invalid_registration');
    }
  } catch {
    // Registration details and service errors stay out of logs and responses.
  }
  return reply(503, 'registration_unavailable');
}

export default {
  fetch(request: Request, env: Env) {
    // EVENTS: event sign-ups and their calendar files share the origin rules and the rate limit.
    return isEventRoute(request) ? handleEvents(request, env) : handleRegistration(request, env);
  },
};
