// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { b64urlDecode, b64urlEncode, encryptPayload, vapidAuthorization } from './webpush';

const enc = new TextEncoder();
async function hmac(key: Uint8Array, data: Uint8Array) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}
const cat = (...p: Uint8Array[]) => {
  const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of p) { o.set(x, i); i += x.length; }
  return o;
};

/** What a phone does with the body: RFC 8291 from the receiving side. */
async function decrypt(body: Uint8Array, uaPrivate: CryptoKey, uaPublic: Uint8Array, auth: Uint8Array): Promise<string> {
  const salt = body.slice(0, 16);
  const idlen = body[20] ?? 0;
  const asPublic = body.slice(21, 21 + idlen);
  const asKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, uaPrivate, 256));
  const ikm = await hmac(await hmac(auth, ecdh), cat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, cat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, cat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const key = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, body.slice(21 + idlen)));
  expect(plain[plain.length - 1]).toBe(2); // last-record delimiter
  return new TextDecoder().decode(plain.slice(0, -1));
}

describe('web push encryption (RFC 8291)', () => {
  // The RFC 8291 Appendix A example was also checked byte for byte while building this; its keys
  // aren't kept here because secret scanners rightly flag private keys in code.
  it('a device can decrypt what we send', async () => {
    const ua = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    const uaPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey));
    const auth = crypto.getRandomValues(new Uint8Array(16));
    const payload = JSON.stringify({ title: 'Last call', body: 'Your actions lock in under an hour.', url: '/today' });
    const body = await encryptPayload(payload, { endpoint: 'https://push.example.test/x', p256dh: b64urlEncode(uaPublic), auth: b64urlEncode(auth) });
    expect(new DataView(body.buffer, body.byteOffset).getUint32(16)).toBe(4096);
    expect(await decrypt(body, ua.privateKey, uaPublic, auth)).toBe(payload);
  });
});

describe('VAPID (RFC 8292)', () => {
  it('signs a JWT for the push service that our public key verifies', async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const keys = { publicKey: b64urlEncode(publicRaw), privateKey: jwk.d as string, subject: 'https://wemovetomorrow.com' };
    const header = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', keys, 1_800_000_000);
    const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
    expect(match).not.toBeNull();
    const [, h, c, sig, k] = match as RegExpExecArray;
    expect(k).toBe(keys.publicKey);
    expect(JSON.parse(new TextDecoder().decode(b64urlDecode(c as string)))).toEqual({
      aud: 'https://fcm.googleapis.com', exp: 1_800_000_000 + 12 * 3600, sub: 'https://wemovetomorrow.com',
    });
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, b64urlDecode(sig as string), enc.encode(`${h}.${c}`));
    expect(ok).toBe(true);
  });
});

it('keeps VAPID by origin across runs for some hours (Reviewer, 27 Dec 00:11), never shares encryption', async () => {
  const { run } = await import('./sender');
  const { sendPush, forgetKeptTokens } = await import('./webpush');
  forgetKeptTokens();
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const point = b64urlEncode(await crypto.subtle.exportKey('raw', keys.publicKey));
  const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'fixture', SEND_ENABLED: 'true',
    VAPID_PUBLIC_KEY: point, VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey('jwk', keys.privateKey)).d! };
  const devices = ['a.test/1', 'a.test/2', 'b.test/3'].map(path => ({
    endpoint: 'https://' + path, p256dh: point, auth: b64urlEncode(crypto.getRandomValues(new Uint8Array(16))),
  }));
  const headers: string[] = [];
  const bodies: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/claim_notification_batch')) return Response.json([{ id: '1', devices }]);
    if (url.endsWith('/report_notifications')) return Response.json(1);
    headers.push(new Headers(init.headers).get('Authorization')!);
    bodies.push(b64urlEncode(init.body as Uint8Array));
    return new Response(null, { status: 201 });
  });
  try {
    for (let i = 0; i < 2; i++) expect((await run(env, sendPush)).sent).toBe(1);
    expect(headers[0] === headers[1]).toBe(true);
    expect(headers[0] === headers[2]).toBe(false);
    // The next run, in the same isolate, uses the token it already signed for that push service.
    expect(headers[0] === headers[3]).toBe(true);
    expect(headers[2] === headers[5]).toBe(true);
    expect(new Set(bodies).size).toBe(6);
  } finally { vi.unstubAllGlobals(); }
});
