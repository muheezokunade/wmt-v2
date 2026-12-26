/**
 * Web Push with nothing but WebCrypto, so it runs in a Cloudflare Worker:
 *   - the message is encrypted for the device (RFC 8291, "aes128gcm" content coding);
 *   - the request is signed with our VAPID key (RFC 8292), so push services know it's us.
 */

export type Device = { endpoint: string; p256dh: string; auth: string };
export type VapidKeys = { publicKey: string; privateKey: string; subject: string; tokens?: Map<string, Promise<string>> };

const enc = new TextEncoder();

export function b64urlDecode(s: string): Uint8Array {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function b64urlEncode(bytes: Uint8Array | ArrayBuffer): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (const b of arr) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

/** An EC P-256 private key from its raw 32-byte scalar and 65-byte uncompressed public point. */
async function importPrivate(d: Uint8Array, publicRaw: Uint8Array, usage: 'sign' | 'deriveBits'): Promise<CryptoKey> {
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    d: b64urlEncode(d),
    x: b64urlEncode(publicRaw.slice(1, 33)),
    y: b64urlEncode(publicRaw.slice(33, 65)),
    ext: true,
  };
  return usage === 'sign'
    ? crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
    : crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
}

/** Test hooks: a fixed salt and sender key pair (RFC 8291 Appendix A uses them). */
export type EncryptOptions = { salt?: Uint8Array; senderPrivate?: Uint8Array; senderPublic?: Uint8Array; recordSize?: number };

/** The encrypted request body for one device (RFC 8291 section 3 and 4). */
export async function encryptPayload(payload: string, device: Device, options: EncryptOptions = {}): Promise<Uint8Array> {
  const uaPublic = b64urlDecode(device.p256dh);
  const authSecret = b64urlDecode(device.auth);
  const salt = options.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const rs = options.recordSize ?? 4096;

  let asPublic: Uint8Array;
  let asPrivateKey: CryptoKey;
  if (options.senderPrivate && options.senderPublic) {
    asPublic = options.senderPublic;
    asPrivateKey = await importPrivate(options.senderPrivate, options.senderPublic, 'deriveBits');
  } else {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
    asPrivateKey = pair.privateKey;
  }

  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asPrivateKey, 256));

  // IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info" || 0x00 || ua_public || as_public, 32)
  const prkKey = await hmac(authSecret, ecdhSecret);
  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1]));
  const ikm = await hmac(prkKey, keyInfo);
  // PRK = HKDF-Extract(salt, IKM); CEK and NONCE from it.
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);

  // One record: the payload and the last-record delimiter 0x02.
  const plaintext = concat(enc.encode(payload), new Uint8Array([2]));
  if (plaintext.length + 16 > rs) throw new Error('payload too large for one record');
  const aes = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, plaintext));

  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, rs);
  header[20] = asPublic.length;
  return concat(header, asPublic, ciphertext);
}

/** The Authorization header value for an endpoint: "vapid t=<JWT>, k=<public key>" (RFC 8292). */
export async function vapidAuthorization(endpoint: string, keys: VapidKeys, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string> {
  const header = b64urlEncode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64urlEncode(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: nowSeconds + 12 * 3600, sub: keys.subject })));
  const unsigned = `${header}.${claims}`;
  const key = await importPrivate(b64urlDecode(keys.privateKey), b64urlDecode(keys.publicKey), 'sign');
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(unsigned));
  return `vapid t=${unsigned}.${b64urlEncode(signature)}, k=${keys.publicKey}`;
}

// RFC 8292 binds the token to the push service origin. Each run creates its own
// keys object and map. Only the authorization is shared, never a device key or body.
// SALAH-ALERTS (Reviewer, #830 27 Dec 00:11, "sign once"): a signed token is also kept in the isolate for 6 hours of
// its 12, by push service and public key, so a warm isolate's next runs don't sign again. It holds no device or body.
const KEEP_MS = 6 * 3600 * 1000;
const kept = new Map<string, { token: Promise<string>; until: number }>();
export function forgetKeptTokens(): void { kept.clear(); }
function authorization(endpoint: string, keys: VapidKeys, now = Date.now()) {
  const origin = new URL(endpoint).origin;
  const cached = keys.tokens?.get(origin);
  if (cached) return cached;
  const key = `${origin} ${keys.publicKey}`;
  const warm = kept.get(key);
  if (warm && warm.until > now) {
    keys.tokens?.set(origin, warm.token);
    return warm.token;
  }
  const token = vapidAuthorization(endpoint, keys, Math.floor(now / 1000));
  keys.tokens?.set(origin, token);
  kept.set(key, { token, until: now + KEEP_MS });
  // A token that failed to sign is never kept.
  token.catch(() => { if (kept.get(key)?.token === token) kept.delete(key); });
  return token;
}

/** Sends one push. Returns the push service's HTTP status (201 created; 404/410 the device is gone). */
export async function sendPush(device: Device, payload: string, keys: VapidKeys, urgent: boolean,
  sink?: { fetch(request: Request): Promise<Response> }, ttl?: number): Promise<number> {
  const body = await encryptPayload(payload, device);
  const init: RequestInit = {
    method: 'POST',
    redirect: 'manual',
    headers: {
      Authorization: await authorization(device.endpoint, keys),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      // SALAH-ALERTS: a salah alert passes its own shorter life (sender.ts SALAH_TTL).
      TTL: String(ttl ?? (urgent ? 3600 : 43200)),
      Urgency: urgent ? 'high' : 'normal',
    },
    body,
  };
  const response = sink ? await sink.fetch(new Request(device.endpoint, init)) : await fetch(device.endpoint, init);
  return response.status;
}
