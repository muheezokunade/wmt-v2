// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { handleRegistration, type Env } from './index';

const registration = {
  season: '2027', name: 'Example', email: 'example@example.test', phone: '+2348012345678', focus: ['Study'],
};
const preview = 'https://sample.wmt-v2.pages.dev';
const edgeIp = '203.0.113.5';
const target = 'https://registration.example.test/v1/register';

function request(body = JSON.stringify(registration), origin = preview, ip = edgeIp) {
  return new Request(target, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body,
  });
}
function fixture(success = true) {
  const limit = vi.fn(async () => ({ success }));
  const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  const env: Env = {
    SUPABASE_URL: 'https://database.example.test',
    SUPABASE_SERVICE_KEY: 'test-fixture',
    ALLOWED_ORIGINS: '',
    ALLOW_PREVIEW_ORIGINS: 'true',
    REGISTRATION_LIMIT: { limit },
  };
  return { env, limit, send };
}

it('checks the edge address before sending a valid registration to the write-only RPC', async () => {
  const { env, limit, send } = fixture();
  const response = await handleRegistration(request(), env, send);
  expect(response.status).toBe(204);
  expect(response.headers.get('Access-Control-Allow-Origin')).toBe(preview);
  expect(limit).toHaveBeenCalledWith({ key: edgeIp });
  expect(send).toHaveBeenCalledWith('https://database.example.test/rest/v1/rpc/register_website_season', expect.objectContaining({
    body: JSON.stringify({ p_season: '2027', p_name: 'Example', p_email: registration.email, p_whatsapp: registration.phone, p_focus: ['Study'] }),
  }));
  expect(limit.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[0]!);
});

it('returns a retry window and skips the database when the address reached the limit', async () => {
  const { env, send } = fixture(false);
  const response = await handleRegistration(request(), env, send);
  expect(response.status).toBe(429);
  expect(response.headers.get('Retry-After')).toBe('60');
  expect(send).not.toHaveBeenCalled();
});

it('fails closed when the edge address or rate limiter is unavailable', async () => {
  const { env, limit, send } = fixture();
  expect((await handleRegistration(request(undefined, preview, ''), env, send)).status).toBe(503);
  limit.mockRejectedValueOnce(new Error('binding unavailable'));
  expect((await handleRegistration(request(), env, send)).status).toBe(503);
  expect(send).not.toHaveBeenCalled();
});

it('rejects untrusted origins and oversized payloads without writing', async () => {
  const { env, send } = fixture();
  expect((await handleRegistration(request(undefined, 'https://outside.example.test'), env, send)).status).toBe(403);
  const large = JSON.stringify({ ...registration, name: 'a'.repeat(5_000) });
  expect((await handleRegistration(request(large), env, send)).status).toBe(400);
  expect(send).not.toHaveBeenCalled();
});

it('INVITE-1: passes a friend\'s code on, in capitals, and leaves out anything that isn\'t one', async () => {
  const { env, send } = fixture();
  expect((await handleRegistration(request(JSON.stringify({ ...registration, friend: 'abcd2345' })), env, send)).status).toBe(204);
  expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body))).toMatchObject({ p_friend: 'ABCD2345' });
  expect((await handleRegistration(request(JSON.stringify({ ...registration, friend: 'not a code' })), env, send)).status).toBe(204);
  expect(JSON.parse(String(send.mock.calls[1]?.[1]?.body))).not.toHaveProperty('p_friend');
});

it('JOIN-SWITCH: while the season is closed the database refuses, and the page is told why', async () => {
  const { env, send } = fixture();
  send.mockResolvedValueOnce(Response.json({ code: '22023', message: 'season_unavailable' }, { status: 400 }));
  const closed = await handleRegistration(request(), env, send);
  expect(closed.status).toBe(403);
  expect(await closed.json()).toEqual({ error: 'join_closed' });
  expect(closed.headers.get('Access-Control-Allow-Origin')).toBe(preview);
  send.mockResolvedValueOnce(Response.json({ code: '22023', message: 'invalid_registration' }, { status: 400 }));
  expect((await handleRegistration(request(), env, send)).status).toBe(400);
});
