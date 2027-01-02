import { allowedOrigin, type Env } from './shared';
import { robotCheck } from './robot';

/**
 * EVENTS (#27, Reviewer 20 Dec): the public event pages.
 *
 * POST /v1/events/register: same rules as the season sign-up. Allowed origins only, JSON only, a small body, the
 * edge address rate-limited before anything reaches the database, and the service-role-only register_event RPC.
 * The database checks every field again. It answers with the event's Meet and WhatsApp links and a calendar token:
 * the page shows the links only after registering.
 *
 * POST /v1/events/feedback (EVENT-RECORDING): the same rules, for the short form in front of an event's recording. The
 * service-role-only submit_event_feedback RPC checks every field again; it answers with the recording's link and nothing
 * else, so nobody can learn from it whether an email was used before.
 *
 * GET /v1/events/calendar?key=…&t=…: that registration's calendar file (text/calendar, inline), with the links. A
 * real address rather than a page-made file, so phones offer to add it to Calendar (#623). Same rate limit; never cached.
 *
 * Nothing is logged and no messages are sent.
 */
export const REGISTER_ROUTE = '/v1/events/register';
export const FEEDBACK_ROUTE = '/v1/events/feedback';
export const CALENDAR_ROUTE = '/v1/events/calendar';
const MAX_BODY_BYTES = 4_096;
/** Two answers of 2,000 letters, at up to 4 bytes a letter in some scripts, and the rest. */
const MAX_FEEDBACK_BYTES = 20_480;
const KEY = /^[a-z0-9][a-z0-9-]{2,58}[a-z0-9]$/;
const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const isEventRoute = (request: Request) => {
  const path = new URL(request.url).pathname;
  return path === REGISTER_ROUTE || path === FEEDBACK_ROUTE || path === CALENDAR_ROUTE;
};

type EventInput = { p_event: string; p_first_name: string; p_email: string; p_whatsapp: string; p_reminder: boolean; p_contact: boolean };
/** TURNSTILE-JOIN: the token read with a registration, kept beside it so it's never sent on to the database. */
const robotTokens = new WeakMap<object, unknown>();

async function readBody<T extends object>(request: Request, most: number, pick: (fields: Record<string, unknown>) => T | null): Promise<T | null> {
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
      if (size > most) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
    const data: unknown = JSON.parse(body + decoder.decode());
    if (!data || typeof data !== 'object') return null;
    const f = data as Record<string, unknown>;
    const input = pick(f);
    if (input && f.turnstile !== undefined) robotTokens.set(input, f.turnstile);
    return input;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function eventInput(f: Record<string, unknown>): EventInput | null {
  if ((['event', 'firstName', 'email', 'phone'] as const).some((k) => typeof f[k] !== 'string')
    || typeof f.reminder !== 'boolean' || typeof f.contact !== 'boolean') return null;
  return {
    p_event: f.event as string, p_first_name: f.firstName as string, p_email: f.email as string,
    p_whatsapp: f.phone as string, p_reminder: f.reminder, p_contact: f.contact,
  };
}

/** Text that may be left out: a string, or nothing. */
const optional = (v: unknown): v is string | null | undefined => v === undefined || v === null || typeof v === 'string';
function feedbackInput(f: Record<string, unknown>) {
  if ((['event', 'firstName', 'email', 'wmt'] as const).some((k) => typeof f[k] !== 'string') || typeof f.wasThere !== 'boolean'
    || !(f.rating === undefined || f.rating === null || Number.isInteger(f.rating)) || !optional(f.takeaway) || !optional(f.better)) return null;
  return {
    p_event: f.event, p_first_name: f.firstName, p_email: f.email, p_was_there: f.wasThere, p_rating: f.rating ?? null,
    p_takeaway: f.takeaway ?? null, p_better: f.better ?? null, p_wmt: f.wmt,
  };
}

type Form = {
  rpc: string; most: number; pick: (fields: Record<string, unknown>) => object | null; answer: readonly string[];
  invalid: string; unavailable: string; refusals: Record<string, number>;
};
const REGISTER: Form = {
  rpc: 'register_event', most: MAX_BODY_BYTES, pick: eventInput, answer: ['title', 'starts_at', 'ends_at', 'meet_link', 'whatsapp_link', 'token'],
  invalid: 'invalid_registration', unavailable: 'registration_unavailable', refusals: { event_closed: 409, event_not_found: 404 },
};
const FEEDBACK: Form = {
  rpc: 'submit_event_feedback', most: MAX_FEEDBACK_BYTES, pick: feedbackInput, answer: ['recording_url'],
  invalid: 'invalid_feedback', unavailable: 'feedback_unavailable', refusals: { no_recording: 409, event_not_found: 404 },
};

function rpc(env: Env, send: typeof fetch, name: string, body: unknown) {
  const key = env.SUPABASE_SERVICE_KEY;
  return send(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function errorWord(response: Response) {
  try {
    const data = await response.json() as { message?: unknown };
    return typeof data.message === 'string' ? data.message : '';
  } catch {
    return '';
  }
}

async function submit(form: Form, request: Request, env: Env, send: typeof fetch): Promise<Response> {
  const origin = allowedOrigin(request, env);
  const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' });
  if (origin) headers.set('Access-Control-Allow-Origin', origin);
  const reply = (status: number, error: string) => Response.json({ error }, { status, headers });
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
  if (!address || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return reply(503, form.unavailable);
  try {
    if (!(await env.REGISTRATION_LIMIT.limit({ key: address })).success) {
      headers.set('Retry-After', '60');
      return reply(429, 'slow_down');
    }
    const input = await readBody(request, form.most, form.pick);
    if (!input) return reply(400, form.invalid);
    if (await robotCheck(env, robotTokens.get(input), 'event', address, send) === 'fail') return reply(403, 'robot_check');
    const upstream = await rpc(env, send, form.rpc, input);
    if (upstream.ok) {
      const data = await upstream.json() as Record<string, unknown>;
      return Response.json(Object.fromEntries(form.answer.map((k) => [k, data?.[k] ?? null])), { status: 200, headers });
    }
    if (upstream.status === 400) {
      const word = await errorWord(upstream);
      const status = Object.hasOwn(form.refusals, word) ? form.refusals[word]! : 0;
      return status ? reply(status, word) : reply(400, form.invalid);
    }
  } catch {
    // What they typed and service errors stay out of logs and responses.
  }
  return reply(503, form.unavailable);
}

/** Text for one iCalendar line: backslashes, semicolons, commas and newlines escaped (RFC 5545 3.3.11). */
const icsText = (value: string) => value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsTime = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** Lines over 75 octets folded with a leading space (RFC 5545 3.1). */
function fold(line: string) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let part = '';
  for (const ch of line) {
    if (new TextEncoder().encode(part + ch).length > (parts.length ? 74 : 75)) {
      parts.push(part);
      part = '';
    }
    part += ch;
  }
  parts.push(part);
  return parts.join('\r\n ');
}

export type CalendarEvent = {
  key: string; title: string; subline: string; description: string; starts_at: string; ends_at: string;
  meet_link: string | null; whatsapp_link: string | null;
};

export function calendarFile(event: CalendarEvent, token: string, stamp = new Date()) {
  const details = [event.subline, event.description,
    event.meet_link ? `Join online: ${event.meet_link}` : '',
    event.whatsapp_link ? `WhatsApp group: ${event.whatsapp_link}` : ''].filter(Boolean).join('\n\n');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//We Move Tomorrow//Events//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.key}-${token}@wemovetomorrow.com`,
    `DTSTAMP:${icsTime(stamp.toISOString())}`,
    `DTSTART:${icsTime(event.starts_at)}`,
    `DTEND:${icsTime(event.ends_at)}`,
    `SUMMARY:${icsText(event.title)}`,
    `DESCRIPTION:${icsText(details)}`,
    ...(event.meet_link ? [`LOCATION:${icsText(event.meet_link)}`, `URL:${event.meet_link}`] : []),
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(event.title)}`, 'TRIGGER:-PT30M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

async function calendar(request: Request, env: Env, send: typeof fetch): Promise<Response> {
  const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
  const reply = (status: number, error: string) => Response.json({ error }, { status, headers });
  if (request.method !== 'GET' && request.method !== 'HEAD') return reply(405, 'method_not_allowed');
  const url = new URL(request.url);
  const key = url.searchParams.get('key') ?? '';
  const token = (url.searchParams.get('t') ?? '').toLowerCase();
  if (!KEY.test(key) || !TOKEN.test(token)) return reply(404, 'not_found');
  const address = request.headers.get('CF-Connecting-IP');
  if (!address || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return reply(503, 'calendar_unavailable');
  try {
    if (!(await env.REGISTRATION_LIMIT.limit({ key: address })).success) {
      headers.set('Retry-After', '60');
      return reply(429, 'slow_down');
    }
    const upstream = await rpc(env, send, 'event_calendar', { p_event: key, p_token: token });
    if (upstream.ok) {
      const event = await upstream.json() as CalendarEvent | null;
      if (!event || typeof event.title !== 'string') return reply(404, 'not_found');
      headers.set('Content-Type', 'text/calendar; charset=utf-8');
      headers.set('Content-Disposition', `inline; filename="${key}.ics"`);
      return new Response(request.method === 'HEAD' ? null : calendarFile(event, token), { status: 200, headers });
    }
  } catch {
    // Service errors stay out of logs and responses.
  }
  return reply(503, 'calendar_unavailable');
}

export function handleEvents(request: Request, env: Env, send = fetch): Promise<Response> {
  const path = new URL(request.url).pathname;
  return path === CALENDAR_ROUTE ? calendar(request, env, send) : submit(path === FEEDBACK_ROUTE ? FEEDBACK : REGISTER, request, env, send);
}
