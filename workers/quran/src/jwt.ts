// G-15d (#27, 17 Dec): check a member's sign-in inside the Worker, without a round trip to Supabase.
// Supabase signs access tokens with an asymmetric key (ES256 or RS256) whose public half it publishes
// at /auth/v1/.well-known/jwks.json. A token signed by one of those keys, issued by this project, for
// signed-in members, and not yet expired, is a member's. Anything else (a legacy HS256 token, a key we
// don't know, a fetch that fails) returns null, and the caller asks Supabase as before.
// Trade-off, same as Supabase's own guidance for getClaims(): a token signed out early stays readable
// here until it expires (at most an hour). The reader serves only public Qur'an content.

type Jwk = JsonWebKey & { kid?: string; alg?: string };
type Header = { alg?: string; kid?: string; typ?: string };
type Claims = { iss?: string; aud?: string | string[]; exp?: number; nbf?: number; role?: string; sub?: string };

const KEYS_MS = 10 * 60_000;
let keys: { url: string; until: number; byKid: Map<string, Jwk> } | undefined;
let pendingKeys: Promise<Map<string, Jwk>> | undefined;

/** Test hook: forget the cached keys. */
export function resetJwks() { keys = undefined; pendingKeys = undefined; }

function base64url(value: string) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
const json = <T,>(value: string) => JSON.parse(new TextDecoder().decode(base64url(value))) as T;

async function fetchKeys(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('jwks_' + response.status);
  const body = await response.json() as { keys?: Jwk[] };
  const byKid = new Map<string, Jwk>();
  for (const key of body.keys ?? []) if (key.kid && (key.kty === 'EC' || key.kty === 'RSA')) byKid.set(key.kid, key);
  keys = { url, until: Date.now() + KEYS_MS, byKid };
  return byKid;
}

async function keyFor(supabaseUrl: string, kid: string) {
  const url = supabaseUrl + '/auth/v1/.well-known/jwks.json';
  const fresh = keys && keys.url === url && keys.until > Date.now();
  if (fresh && keys!.byKid.has(kid)) return keys!.byKid.get(kid);
  // Not cached, stale, or a new key after a rotation: fetch once, shared by concurrent requests.
  pendingKeys ??= fetchKeys(url).finally(() => { pendingKeys = undefined; });
  return (await pendingKeys).get(kid);
}

const algorithms: Record<string, { import: EcKeyImportParams | RsaHashedImportParams; verify: AlgorithmIdentifier | EcdsaParams }> = {
  ES256: { import: { name: 'ECDSA', namedCurve: 'P-256' }, verify: { name: 'ECDSA', hash: 'SHA-256' } },
  RS256: { import: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, verify: { name: 'RSASSA-PKCS1-v1_5' } },
};

/**
 * true: a valid member's token. false: a token signed by a known key that fails a check (expired,
 * another project, not a signed-in member, bad signature). null: can't tell here; ask Supabase.
 */
export async function verifyMemberToken(token: string, supabaseUrl: string, now = Date.now()): Promise<boolean | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let header: Header;
  let claims: Claims;
  try { header = json<Header>(parts[0]!); claims = json<Claims>(parts[1]!); } catch { return null; }
  const algorithm = header.alg ? algorithms[header.alg] : undefined;
  if (!algorithm || !header.kid) return null;
  let jwk: Jwk | undefined;
  try { jwk = await keyFor(supabaseUrl, header.kid); } catch { return null; }
  if (!jwk) return null;
  try {
    const material: JsonWebKey = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, n: jwk.n, e: jwk.e };
    const key = await crypto.subtle.importKey('jwk', material, algorithm.import, false, ['verify']);
    const signed = await crypto.subtle.verify(algorithm.verify, key, base64url(parts[2]!),
      new TextEncoder().encode(parts[0] + '.' + parts[1]));
    if (!signed) return false;
  } catch { return null; }
  const seconds = now / 1000;
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  return claims.iss === supabaseUrl + '/auth/v1'
    && audience.includes('authenticated') && claims.role === 'authenticated' && typeof claims.sub === 'string'
    && typeof claims.exp === 'number' && claims.exp > seconds
    && (claims.nbf === undefined || claims.nbf <= seconds + 30);
}
