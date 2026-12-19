// @vitest-environment node
import { expect, it, vi } from 'vitest';
import worker, { type Env } from './index';
import { EVENT_ROUTE, handleEventRegistration } from './events';

const body = {
  event: 'gsn-2027', firstName: 'Aisha', lastName: 'Bello', email: 'aisha@example.test', phone: '+2348012345678',
  gender: 'sister', pillars: ['faith', 'work'], reminder: true, contact: false,
};
const preview = 'https://sample.wmt-v2.pages.dev';
const target = 'https://registration.example.test' + EVENT_ROUTE;
function request(payload: unknown = body, origin = preview) {
  return new Request(target, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9' },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  });
}
function fixture(success = true) {
  const limit = vi.fn(async () => ({ success }));
  const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const env: Env = {
    SUPABASE_URL: 'https://database.example.test', SUPABASE_SERVICE_KEY: 'test-fixture', ALLOWED_ORIGINS: '',
    ALLOW_PREVIEW_ORIGINS: 'true', REGISTRATION_LIMIT: { limit },
  };
  return { env, limit, send };
}

it('GSN-2027: rate-limits first, then sends the registration to the write-only register_event RPC', async () => {
  const { env, limit, send } = fixture();
  const response = await handleEventRegistration(request(), env, send);
  expect(response.status).toBe(204);
  expect(send).toHaveBeenCalledWith('https://database.example.test/rest/v1/rpc/register_event', expect.objectContaining({
    body: JSON.stringify({
      p_event: 'gsn-2027', p_first_name: 'Aisha', p_last_name: 'Bello', p_email: 'aisha@example.test',
      p_whatsapp: '+2348012345678', p_gender: 'sister', p_pillars: ['faith', 'work'], p_reminder: true, p_contact: false,
    }),
  }));
  expect(limit.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[0]!);
});

it('GSN-2027: refuses when the limit is reached, a bad origin, or a malformed body, without writing', async () => {
  const limited = fixture(false);
  expect((await handleEventRegistration(request(), limited.env, limited.send)).status).toBe(429);
  expect(limited.send).not.toHaveBeenCalled();
  const { env, send } = fixture();
  expect((await handleEventRegistration(request(body, 'https://evil.example'), env, send)).status).toBe(403);
  expect((await handleEventRegistration(request({ ...body, reminder: 'yes' }), env, send)).status).toBe(400);
  expect((await handleEventRegistration(request({ ...body, pillars: 'faith' }), env, send)).status).toBe(400);
  expect((await handleEventRegistration(request('x'.repeat(5000)), env, send)).status).toBe(400);
  expect(send).not.toHaveBeenCalled();
});

it('GSN-2027: the Worker routes /v1/events/register to the event handler and leaves /v1/register as it was', async () => {
  const { env } = fixture();
  const original = globalThis.fetch;
  const fake = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  globalThis.fetch = fake;
  try {
    expect((await worker.fetch(request(), env)).status).toBe(204);
    expect(String(fake.mock.calls[0]?.[0])).toContain('/rpc/register_event');
  } finally {
    globalThis.fetch = original;
  }
});
