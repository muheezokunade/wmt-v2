// @vitest-environment node
import { expect, it, vi } from 'vitest';
import worker, { type Env } from './index';
import { CALENDAR_ROUTE, FEEDBACK_ROUTE, REGISTER_ROUTE, calendarFile, handleEvents } from './events';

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

// EVENT-RECORDING: the short form in front of an event's recording.
const feedback = { event: 'goal-setting-night-2027', firstName: 'Aisha', email: 'aisha@example.test', wasThere: true, rating: 4, takeaway: 'Start small.', better: null, wmt: 'want' };
const LINK = 'https://youtu.be/AAAAAAAAAAA';
const feedbackRequest = (payload: unknown = feedback, headers: Record<string, string> = {}, method = 'POST') => new Request(base + FEEDBACK_ROUTE, {
  method, headers: { Origin: preview, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9', ...headers },
  ...(method === 'POST' ? { body: typeof payload === 'string' ? payload : JSON.stringify(payload) } : {}),
});
const recorded = (success = true) => fixture(success, () => Response.json({ recording_url: LINK, email: 'kept out', seen_before: true }));

it('EVENT-RECORDING: rate-limits first, sends the answers to submit_event_feedback, and gives back only the link', async () => {
  const { env, limit, send } = recorded();
  const response = await handleEvents(feedbackRequest(), env, send);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ recording_url: LINK });
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(response.headers.get('Access-Control-Allow-Origin')).toBe(preview);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith('https://database.example.test/rest/v1/rpc/submit_event_feedback', expect.objectContaining({
    body: JSON.stringify({ p_event: feedback.event, p_first_name: 'Aisha', p_email: 'aisha@example.test', p_was_there: true, p_rating: 4, p_takeaway: 'Start small.', p_better: null, p_wmt: 'want' }),
  }));
  expect(limit.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[0]!);
});

it('EVENT-RECORDING: somebody who wasn’t there sends no rating, and may leave both answers out', async () => {
  const { env, send } = recorded();
  const short = { event: feedback.event, firstName: 'Aisha', email: feedback.email, wmt: 'not_now' };
  expect((await handleEvents(feedbackRequest({ ...short, wasThere: false }), env, send)).status).toBe(200);
  expect(JSON.parse(String(send.mock.calls[0]![1]!.body))).toMatchObject({ p_was_there: false, p_rating: null, p_takeaway: null, p_better: null });
});

it('EVENT-RECORDING: refuses another site, a form that isn’t JSON, the limit, or a wrong shape, and asks the database nothing', async () => {
  const { env, send } = recorded();
  const status = async (r: Request) => (await handleEvents(r, env, send)).status;
  expect(await status(feedbackRequest(feedback, { Origin: 'https://evil.example' }))).toBe(403);
  expect(await status(feedbackRequest(feedback, { 'Content-Type': 'text/plain' }))).toBe(415);
  expect(await status(feedbackRequest(undefined, {}, 'GET'))).toBe(405);
  expect(await status(feedbackRequest(undefined, {}, 'OPTIONS'))).toBe(204);
  for (const wrong of [{ email: 5 }, { firstName: undefined }, { wasThere: 'yes' }, { rating: '4' }, { rating: 3.5 }, { takeaway: 7 }, { better: {} }, { wmt: null }]) {
    const answer = await handleEvents(feedbackRequest({ ...feedback, ...wrong }), env, send);
    expect([answer.status, await answer.json()]).toEqual([400, { error: 'invalid_feedback' }]);
  }
  expect(await status(feedbackRequest('not json'))).toBe(400);
  expect(await status(feedbackRequest('x'.repeat(21_000)))).toBe(400);
  const limited = recorded(false);
  expect((await handleEvents(feedbackRequest(), limited.env, limited.send)).status).toBe(429);
  expect(send).not.toHaveBeenCalled();
  expect(limited.send).not.toHaveBeenCalled();
});

it('EVENT-RECORDING: two answers of 2,000 letters fit in any script; a registration’s body stays small', async () => {
  const { env, send } = recorded();
  expect((await handleEvents(feedbackRequest({ ...feedback, takeaway: 'ض'.repeat(2000), better: '😀'.repeat(2000) }), env, send)).status).toBe(200);
  expect((await handleEvents(request({ ...body, firstName: 'x'.repeat(5000) }), env, send)).status).toBe(400);
});

it('EVENT-RECORDING: each refusal has its own answer, and a fault says nothing about it', async () => {
  for (const [message, status, error] of [['no_recording', 409, 'no_recording'], ['event_not_found', 404, 'event_not_found'], ['invalid_feedback', 400, 'invalid_feedback'], ['toString', 400, 'invalid_feedback']] as const) {
    const { env, send } = fixture(true, () => Response.json({ code: '22023', message }, { status: 400 }));
    const answer = await handleEvents(feedbackRequest(), env, send);
    expect([answer.status, await answer.json()]).toEqual([status, { error }]);
  }
  const down = fixture(true, () => Response.json({ message: 'aisha@example.test' }, { status: 500 }));
  expect(await (await handleEvents(feedbackRequest(), down.env, down.send)).json()).toEqual({ error: 'feedback_unavailable' });
});

it('EVENT-RECORDING: with the robot check on, no token means no answer and no write; nothing typed is logged', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const { env, send } = recorded();
  const answer = await handleEvents(feedbackRequest(), { ...env, TURNSTILE_JOIN: 'on', TURNSTILE_SECRET: 'test-fixture' }, send);
  expect([answer.status, await answer.json()]).toEqual([403, { error: 'robot_check' }]);
  expect(send).not.toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/aisha|small/i);
  log.mockRestore();
});

it('EVENT-RECORDING: the Worker itself has the route', async () => {
  const fake = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ recording_url: LINK }));
  expect((await worker.fetch(feedbackRequest(), recorded().env)).status).toBe(200);
  expect(String(fake.mock.calls[0]?.[0])).toContain('/rpc/submit_event_feedback');
  fake.mockRestore();
});
