import { allowedOrigin, type Env } from './shared';

/**
 * GSN-2027: POST /v1/events/register, from the public /2027 page. Same rules as the season sign-up: allowed origins
 * only, JSON only, a small body, the edge address rate-limited before anything reaches the database, and the write-only
 * register_event RPC called with the service key. The database checks every field again; nothing is logged.
 */
export const EVENT_ROUTE = '/v1/events/register';
const MAX_BODY_BYTES = 4_096;

type EventInput = {
  p_event: string; p_first_name: string; p_last_name: string; p_email: string; p_whatsapp: string; p_gender: string;
  p_pillars: string[]; p_reminder: boolean; p_contact: boolean;
};

async function readEvent(request: Request): Promise<EventInput | null> {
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
    const f = data as Record<string, unknown>;
    const text = ['event', 'firstName', 'lastName', 'email', 'phone', 'gender'] as const;
    if (text.some((k) => typeof f[k] !== 'string') || !Array.isArray(f.pillars) || f.pillars.length > 4 ||
      f.pillars.some((v) => typeof v !== 'string') || typeof f.reminder !== 'boolean' || typeof f.contact !== 'boolean') return null;
    return {
      p_event: f.event as string, p_first_name: f.firstName as string, p_last_name: f.lastName as string,
      p_email: f.email as string, p_whatsapp: f.phone as string, p_gender: f.gender as string,
      p_pillars: f.pillars as string[], p_reminder: f.reminder, p_contact: f.contact,
    };
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function handleEventRegistration(request: Request, env: Env, send = fetch): Promise<Response> {
  const origin = allowedOrigin(request, env);
  const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' });
  if (origin) headers.set('Access-Control-Allow-Origin', origin);
  const reply = (status: number, error: string) => Response.json({ error }, { status, headers });
  if (new URL(request.url).pathname !== EVENT_ROUTE) return reply(404, 'not_found');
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
  const address = request.headers.get('CF-Connecting-IP');
  if (!address || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return reply(503, 'registration_unavailable');
  try {
    if (!(await env.REGISTRATION_LIMIT.limit({ key: address })).success) {
      headers.set('Retry-After', '60');
      return reply(429, 'slow_down');
    }
    const input = await readEvent(request);
    if (!input) return reply(400, 'invalid_registration');
    const key = env.SUPABASE_SERVICE_KEY;
    const upstream = await send(`${env.SUPABASE_URL}/rest/v1/rpc/register_event`, {
      method: 'POST',
      headers: {
        apikey: key,
        ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    });
    if (upstream.ok) return new Response(null, { status: 204, headers });
    if (upstream.status === 400) return reply(400, 'invalid_registration');
  } catch {
    // Registration details and service errors stay out of logs and responses.
  }
  return reply(503, 'registration_unavailable');
}
