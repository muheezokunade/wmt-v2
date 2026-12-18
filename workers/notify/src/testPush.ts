import { isSpaceOrigin } from '../../shared/spaceHost';
import type { Env, Push } from './sender';
import type { Device } from './webpush';

/**
 * D-08: "Send a test" from You → Settings → Notifications.
 *
 *   OPTIONS/POST /v1/test?space=<id>   with the member's sign-in token (Authorization: Bearer).
 *
 * Checks the token with Supabase Auth, then start_test_push (service role only) records an urgent
 * lock-reminder test for THAT member and returns their devices. Each device gets it once, now, through
 * the same push code as the real reminders, and the result is reported back with report_notification
 * (which removes devices that are gone). The member's id always comes from Auth, never the browser.
 */
export interface TestEnv extends Env {
  /** Comma-separated exact origins allowed to ask (the app). */
  ALLOWED_ORIGINS?: string;
  /** "true" on staging only: also allow pull request previews (https://<branch>.wmt-v2.pages.dev). */
  ALLOW_PREVIEW_ORIGINS?: string;
  /** "true" only once Spaces have their own addresses (MT-08): also allow https://<space>.wemovetomorrow.com. */
  ALLOW_SPACE_ORIGINS?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PREVIEW_ORIGIN = /^https:\/\/[a-z0-9-]+\.wmt-v2\.pages\.dev$/;

function allowedOrigin(origin: string | null, env: TestEnv): string | null {
  if (!origin) return null;
  const listed = (env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
  if (listed.includes(origin)) return origin;
  if (env.ALLOW_SPACE_ORIGINS === 'true' && isSpaceOrigin(origin)) return origin;
  return env.ALLOW_PREVIEW_ORIGINS === 'true' && PREVIEW_ORIGIN.test(origin) ? origin : null;
}

function reply(status: number, body: unknown, origin: string | null): Response {
  const cors: Record<string, string> = origin
    ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' }
    : { Vary: 'Origin' };
  return new Response(body === null ? null : JSON.stringify(body), {
    status, headers: { ...(body === null ? {} : { 'Content-Type': 'application/json' }), 'Cache-Control': 'no-store', ...cors },
  });
}

// New-style secret keys go in apikey only; a legacy service_role JWT in both headers (as sender.ts).
const serviceHeaders = (key: string): Record<string, string> =>
  key.startsWith('sb_') ? { apikey: key, 'Content-Type': 'application/json' }
    : { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

type Started = { id: string | null; title?: string; body?: string; url?: string; devices: Device[]; error?: string };

export async function handleTestPush(request: Request, env: TestEnv, push: Push): Promise<Response> {
  const origin = allowedOrigin(request.headers.get('Origin'), env);
  if (request.method === 'OPTIONS') return reply(204, null, origin);
  if (!origin) return reply(403, { error: 'origin_not_allowed' }, null);
  const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return reply(401, { error: 'not_signed_in' }, origin);
  const space = new URL(request.url).searchParams.get('space') ?? '';
  if (!UUID.test(space)) return reply(400, { error: 'bad_space' }, origin);
  if (env.SEND_ENABLED !== 'true' || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.SUPABASE_SERVICE_KEY) {
    return reply(503, { error: 'sending_off' }, origin);
  }

  const auth = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { ...serviceHeaders(env.SUPABASE_SERVICE_KEY), Authorization: `Bearer ${token}` },
  }).catch(() => null);
  const who = auth?.ok ? ((await auth.json().catch(() => ({}))) as { id?: string }) : {};
  if (!who.id) return reply(401, { error: 'not_signed_in' }, origin);

  const started = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/start_test_push`, {
    method: 'POST', headers: serviceHeaders(env.SUPABASE_SERVICE_KEY), body: JSON.stringify({ p_user: who.id, p_space: space }),
  }).catch(() => null);
  if (!started) return reply(502, { error: 'unreachable' }, origin);
  if (started.status === 429) return reply(429, { error: 'slow_down' }, origin);
  if (started.status === 403) return reply(403, { error: 'not_a_member' }, origin);
  if (!started.ok) return reply(502, { error: 'start_failed' }, origin);
  const test = (await started.json()) as Started;
  if (!test.id || test.devices.length === 0) return reply(409, { error: test.error ?? 'no_device' }, origin);

  const keys = { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: 'https://wemovetomorrow.com' };
  const payload = JSON.stringify({ title: test.title, body: test.body, url: test.url, tag: test.id });
  const gone: string[] = [];
  let sent = 0;
  let error: string | null = null;
  for (const device of test.devices) {
    try {
      const status = await push(device, payload, keys, true);
      if (status === 404 || status === 410) gone.push(device.endpoint);
      else if (status >= 200 && status < 300) sent += 1;
      else error = `HTTP ${status}`;
    } catch (err) {
      error = err instanceof Error ? err.message : 'send failed';
    }
  }
  await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/report_notification`, {
    method: 'POST', headers: serviceHeaders(env.SUPABASE_SERVICE_KEY),
    body: JSON.stringify({ p_id: test.id, p_sent: sent > 0, p_error: sent > 0 ? null : error ?? 'no device took it', p_gone_endpoints: gone }),
  }).catch(() => null);
  return reply(200, { sent, devices: test.devices.length }, origin);
}
