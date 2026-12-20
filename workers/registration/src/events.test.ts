// @vitest-environment node
import { expect, it, vi } from 'vitest';
import worker, { type Env } from './index';
import { CALENDAR_ROUTE, REGISTER_ROUTE, calendarFile, handleEvents } from './events';

const body = { event: 'goal-setting-night-2027', firstName: 'Aisha', email: 'aisha@example.test', phone: '+2348012345678', reminder: true, contact: false };
const preview = 'https://sample.wmt-v2.pages.dev';
const base = 'https://registration.example.test';
// A made-up registration id in the uuid shape the route checks.
const regId = '00000000-0000-4000-8000-0000000000aa';
const saved = {
  title: 'Goal-Setting Night', starts_at: '2026-12-30T19:30:00+00:00', ends_at: '2026-12-30T20:30:00+00:00',
  meet_link: 'https://meet.example.test/abc', whatsapp_link: 'https://chat.whatsapp.com/ABCDEFGHIJKL', token: regId, extra: 'kept out',
};
function request(payload: unknown = body, origin = preview) {
  return new Request(base + REGISTER_ROUTE, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9' },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  });
}
const calendarRequest = (query: string) => new Request(base + CALENDAR_ROUTE + query, { headers: { 'CF-Connecting-IP': '203.0.113.9' } });
function fixture(success = true, answer: () => Response = () => Response.json(saved)) {
  const limit = vi.fn(async () => ({ success }));
  const send = vi.fn<typeof fetch>(async () => answer());
  const env: Env = {
    SUPABASE_URL: 'https://database.example.test', SUPABASE_SERVICE_KEY: 'test-fixture', ALLOWED_ORIGINS: '',
    ALLOW_PREVIEW_ORIGINS: 'true', REGISTRATION_LIMIT: { limit },
  };
  return { env, limit, send };
}

it('EVENTS: rate-limits first, sends the registration to register_event, and returns only the links and calendar id', async () => {
  const { env, limit, send } = fixture();
  const response = await handleEvents(request(), env, send);
  expect(response.status).toBe(200);
  expect(send).toHaveBeenCalledWith('https://database.example.test/rest/v1/rpc/register_event', expect.objectContaining({
    body: JSON.stringify({ p_event: 'goal-setting-night-2027', p_first_name: 'Aisha', p_email: 'aisha@example.test', p_whatsapp: '+2348012345678', p_reminder: true, p_contact: false }),
  }));
  expect(limit.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[0]!);
  expect(await response.json()).toEqual({
    title: 'Goal-Setting Night', starts_at: saved.starts_at, ends_at: saved.ends_at, meet_link: saved.meet_link, whatsapp_link: saved.whatsapp_link, token: regId,
  });
  expect(response.headers.get('Cache-Control')).toBe('no-store');
});

it('EVENTS: refuses when the limit is reached, a bad origin, or a malformed body, without writing', async () => {
  const limited = fixture(false);
  expect((await handleEvents(request(), limited.env, limited.send)).status).toBe(429);
  expect(limited.send).not.toHaveBeenCalled();
  const { env, send } = fixture();
  expect((await handleEvents(request(body, 'https://evil.example'), env, send)).status).toBe(403);
  expect((await handleEvents(request({ ...body, reminder: 'yes' }), env, send)).status).toBe(400);
  expect((await handleEvents(request({ ...body, email: 5 }), env, send)).status).toBe(400);
  expect((await handleEvents(request('x'.repeat(5000)), env, send)).status).toBe(400);
  expect(send).not.toHaveBeenCalled();
});

it('EVENTS: a closed or unknown event gets its own answer', async () => {
  const closed = fixture(true, () => Response.json({ code: '22023', message: 'event_closed' }, { status: 400 }));
  expect((await handleEvents(request(), closed.env, closed.send)).status).toBe(409);
  const missing = fixture(true, () => Response.json({ code: '22023', message: 'event_not_found' }, { status: 400 }));
  expect((await handleEvents(request(), missing.env, missing.send)).status).toBe(404);
  const invalid = fixture(true, () => Response.json({ code: '22023', message: 'invalid_registration' }, { status: 400 }));
  expect((await handleEvents(request(), invalid.env, invalid.send)).status).toBe(400);
});

it('EVENTS: the calendar route serves text/calendar for one registration id, never cached', async () => {
  const { env, send } = fixture(true, () => Response.json({ key: 'goal-setting-night-2027', subline: 'Online and free.', description: 'Plan 2027; together, honestly.', ...saved }));
  const response = await handleEvents(calendarRequest(`?key=goal-setting-night-2027&t=${regId}`), env, send);
  expect(response.status).toBe(200);
  expect(response.headers.get('Content-Type')).toBe('text/calendar; charset=utf-8');
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(response.headers.get('Content-Disposition')).toBe('inline; filename="goal-setting-night-2027.ics"');
  expect(send).toHaveBeenCalledWith('https://database.example.test/rest/v1/rpc/event_calendar', expect.objectContaining({
    body: JSON.stringify({ p_event: 'goal-setting-night-2027', p_token: regId }),
  }));
  const text = await response.text();
  expect(text).toContain('DTSTART:20261230T193000Z');
  expect(text).toContain('DTEND:20261230T203000Z');
  expect(text).toContain('LOCATION:https://meet.example.test/abc');
  expect(text).toContain('Plan 2027\\; together\\, honestly.');
});

it('EVENTS: the calendar route refuses a bad key or id without asking the database, and 404s an unknown id', async () => {
  const { env, send } = fixture(true, () => Response.json(null));
  expect((await handleEvents(calendarRequest('?key=../x&t=' + regId), env, send)).status).toBe(404);
  expect((await handleEvents(calendarRequest('?key=goal-setting-night-2027&t=nope'), env, send)).status).toBe(404);
  expect(send).not.toHaveBeenCalled();
  expect((await handleEvents(calendarRequest(`?key=goal-setting-night-2027&t=${regId}`), env, send)).status).toBe(404);
  const limited = fixture(false);
  expect((await handleEvents(calendarRequest(`?key=goal-setting-night-2027&t=${regId}`), limited.env, limited.send)).status).toBe(429);
});

it('EVENTS: calendar lines are CRLF and folded at 75 octets', () => {
  const file = calendarFile({ key: 'k-k-k', title: 'T'.repeat(120), subline: '', description: '', starts_at: saved.starts_at, ends_at: saved.ends_at, meet_link: null, whatsapp_link: null }, regId, new Date('2026-12-20T00:00:00Z'));
  expect(file.endsWith('\r\n')).toBe(true);
  for (const line of file.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  expect(file).toContain('\r\n T');
});

it('EVENTS: the Worker routes the event paths to the event handlers and leaves /v1/register as it was', async () => {
  const { env } = fixture();
  const original = globalThis.fetch;
  const fake = vi.fn<typeof fetch>(async () => Response.json(saved));
  globalThis.fetch = fake;
  try {
    expect((await worker.fetch(request(), env)).status).toBe(200);
    expect(String(fake.mock.calls[0]?.[0])).toContain('/rpc/register_event');
  } finally {
    globalThis.fetch = original;
  }
});
