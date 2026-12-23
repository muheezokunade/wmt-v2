/**
 * MAIL-FALLBACK: Supabase Auth signs every hook request the Standard Webhooks way: three headers, `webhook-id`,
 * `webhook-timestamp` (seconds) and `webhook-signature` ("v1,<base64>", several separated by spaces), over
 * "<id>.<timestamp>.<body>", HMAC-SHA256 with the secret's base64 part (the secret is "v1,whsec_<base64>").
 * Anything else is refused: otherwise anyone could send mail in our name.
 */
const TOLERANCE_SECONDS = 5 * 60;

export type Signed = { id: string; body: string };

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function toBase64(bytes: ArrayBuffer): string {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Same length, every character compared: no early exit that tells an attacker how much matched. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function sign(secret: string, id: string, timestamp: string, body: string): Promise<string> {
  const raw = secret.replace(/^v1,/, '').replace(/^whsec_/, '');
  const key = await crypto.subtle.importKey('raw', fromBase64(raw), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${timestamp}.${body}`));
  return `v1,${toBase64(mac)}`;
}

/** The request's id and body when its signature is ours and recent; null otherwise. Never throws. */
export async function verified(request: Request, secret: string | undefined, nowSeconds: number): Promise<Signed | null> {
  if (!secret || !/^v1,whsec_[A-Za-z0-9+/=]+$/.test(secret)) return null;
  const id = request.headers.get('webhook-id');
  const timestamp = request.headers.get('webhook-timestamp');
  const signatures = request.headers.get('webhook-signature');
  if (!id || id.length > 256 || !timestamp || !/^[0-9]{1,12}$/.test(timestamp) || !signatures) return null;
  if (Math.abs(nowSeconds - Number(timestamp)) > TOLERANCE_SECONDS) return null;
  const body = await request.text();
  if (body.length > 20_000) return null;
  try {
    const expected = await sign(secret, id, timestamp, body);
    return signatures.split(' ').some((candidate) => sameText(candidate, expected)) ? { id, body } : null;
  } catch {
    return null;
  }
}
