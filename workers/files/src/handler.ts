/**
 * The files Worker (F-07, 01 Engineering Design 9).
 *
 *   POST /v1/files?space=<uuid>&kind=<kind>[&seconds=<n>]   body: the file    -> 201 { id, ... }
 *   GET  /v1/files/<uuid>/link                                                -> 200 { url, expiresAt }
 *   GET  /v1/files/<uuid>/content                                             -> 200 the file (G-10 data download)
 *   GET  /v1/health                                                           -> 200 ok
 *
 * Both file routes act with the member's own Supabase sign-in (Authorization: Bearer <token>).
 * The files table's RLS decides who may see a file.
 *
 * AUD-02 (17 Dec): members can no longer write files rows themselves (a row with no upload cleared a
 * missed-day note). Only this Worker records an upload, with the Supabase service key, through three
 * functions only the service role may call: create_uploaded_file (after checking who the member is
 * from her own sign-in; the database still checks she's in the Space, her rate limit and the switch),
 * then file_stored once the bytes are in R2, or discard_uploaded_file if they couldn't be stored.
 * A voice note's length is read from the file (duration.ts), never taken on trust: it also needs
 * enough bytes for that length.
 */
import { CLOCK_SLACK_SECONDS, MIN_VOICE_BYTES_PER_SECOND, voiceSeconds } from './duration';

import { isSpaceOrigin } from '../../shared/spaceHost';

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  /** AUD-02: records uploads (create_uploaded_file, file_stored, discard_uploaded_file). A Worker secret. */
  SUPABASE_SERVICE_KEY?: string;
  R2_ACCOUNT_ID: string;
  /** wmt-v2-files-staging or wmt-v2-files: one bucket per environment, each with its own keys. */
  R2_BUCKET: string;
  /** Comma-separated exact origins allowed to call this Worker. */
  ALLOWED_ORIGINS: string;
  /** "true" on staging only: also allow pull request previews (https://<branch>.wmt-v2.pages.dev). */
  ALLOW_PREVIEW_ORIGINS?: string;
  /** "true" only once Spaces have their own addresses (MT-08): also allow https://<space>.wemovetomorrow.com. */
  ALLOW_SPACE_ORIGINS?: string;
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;
  /** F-08: Sentry for this Worker; set at deploy time from the SENTRY_DSN repository variable. */
  SENTRY_DSN?: string;
  SENTRY_ENVIRONMENT?: string;
  /** "true" on staging only: GET /v1/debug/sentry throws a labelled test error. */
  SENTRY_TEST_ROUTE?: string;
}

/** What the Worker needs from R2, so tests can stand in for it. */
export interface Storage {
  put(key: string, body: ArrayBuffer, contentType: string): Promise<boolean>;
  signedGetUrl(key: string, seconds: number): Promise<string>;
  /** The object itself, or null if it isn't there. */
  get(key: string): Promise<{ body: ReadableStream | ArrayBuffer; contentType: string; size: number | null } | null>;
}

export const MAX_BYTES = 10 * 1024 * 1024; // 10 MB per file (01 9)
export const MAX_VOICE_SECONDS = 600; // 10 minutes (Muheez, 24 Dec); the database checks the same (780000)
export const LINK_SECONDS = 600; // download links work for 10 minutes (01 9)

// PAUSE-REQUEST: 'pause_photo' is the letter or ticket with a pause request (an image or a PDF), private to her and admins.
const KINDS = new Set(['reflection_note', 'buddy_note', 'post_voice_note', 'community_voice_note', 'post_image', 'donation_proof', 'journal_note', 'pause_photo']);
const SPACE_KINDS = new Set(['reflection_note', 'buddy_note']);
const VOICE_KINDS = new Set(['reflection_note', 'buddy_note', 'post_voice_note', 'community_voice_note', 'journal_note']);
const MIMES = new Set(['audio/webm', 'audio/ogg', 'audio/mp4', 'image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
/**
 * F-19 (#272): the first bytes of each type the app sends. The browser's Content-Type is only a claim,
 * and the file is later served with it, so a web page or a script must not get in labelled as a photo,
 * a proof or a voice note.
 */
const SIGNATURES: Record<string, (b: Uint8Array) => boolean> = {
  'image/png': (b) => starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  'image/jpeg': (b) => starts(b, [0xff, 0xd8, 0xff]),
  'image/webp': (b) => starts(b, ascii('RIFF')) && starts(b, ascii('WEBP'), 8),
  'application/pdf': (b) => starts(b, ascii('%PDF-')),
  'audio/webm': (b) => starts(b, [0x1a, 0x45, 0xdf, 0xa3]),
  'audio/ogg': (b) => starts(b, ascii('OggS')),
  'audio/mp4': (b) => starts(b, ascii('ftyp'), 4),
};
function ascii(text: string): number[] {
  return [...text].map((c) => c.charCodeAt(0));
}
function starts(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return bytes.length >= offset + signature.length && signature.every((byte, i) => bytes[offset + i] === byte);
}
/** True when the file's first bytes are those of its declared type. */
export function contentMatches(mime: string, body: ArrayBuffer): boolean {
  const check = SIGNATURES[mime];
  return check ? check(new Uint8Array(body, 0, Math.min(body.byteLength, 16))) : false;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PREVIEW_ORIGIN = /^https:\/\/[a-z0-9-]+\.wmt-v2\.pages\.dev$/;

function allowedOrigin(origin: string | null, env: Env): string | null {
  if (!origin) return null;
  const listed = env.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  if (listed.includes(origin)) return origin;
  if (env.ALLOW_SPACE_ORIGINS === 'true' && isSpaceOrigin(origin)) return origin;
  return env.ALLOW_PREVIEW_ORIGINS === 'true' && PREVIEW_ORIGIN.test(origin) ? origin : null;
}

function cors(origin: string | null): Record<string, string> {
  return origin
    ? {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '86400',
        'Access-Control-Expose-Headers': 'Retry-After',
        Vary: 'Origin',
      }
    : { Vary: 'Origin' };
}

function json(status: number, body: unknown, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(origin) },
  });
}

const fail = (status: number, error: string, origin: string | null) => json(status, { error }, origin);

function bearer(request: Request): string | null {
  const header = request.headers.get('Authorization') ?? '';
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match?.[1] ?? null;
}

function rest(env: Env, token: string, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined),
    },
  });
}

/** Maps a PostgREST refusal to our answer. 401: not signed in; RLS or grants: 403; checks: 400; rate limit: 429. */
async function restFailure(response: Response, origin: string | null): Promise<Response> {
  if (response.status === 401) return fail(401, 'not_signed_in', origin);
  const body = (await response.json().catch(() => ({}))) as { code?: string; hint?: string };
  // F-11: the database's rate limit (PT429). Pass it on, with how long to wait.
  if (response.status === 429 || body.code === 'PT429') {
    const seconds = /(\d+) seconds/.exec(body.hint ?? '')?.[1] ?? '60';
    const res = fail(429, 'slow_down', origin);
    res.headers.set('Retry-After', seconds);
    return res;
  }
  // F-13: a switch in public.feature_flags has paused uploads (PT503).
  if (response.status === 503 || body.code === 'PT503') return fail(503, 'feature_paused', origin);
  if (response.status === 403 || body.code === '42501') return fail(403, 'not_allowed', origin);
  if (body.code === '23514' || body.code === '22P02' || response.status === 400) return fail(400, 'invalid_file', origin);
  return fail(502, 'database_error', origin);
}

/** The member behind a sign-in, from Supabase Auth itself; null if it isn't a valid sign-in. */
async function memberOf(env: Env, token: string): Promise<string | null> {
  const response = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
  }).catch(() => null);
  if (!response?.ok) return null;
  const user = (await response.json().catch(() => null)) as { id?: string } | null;
  return user?.id && UUID.test(user.id) ? user.id : null;
}

/** One of the three service-role functions that record an upload. */
function serviceRpc(env: Env, name: string, args: Record<string, unknown>): Promise<Response> {
  return fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_SERVICE_KEY ?? '', Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY ?? ''}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
}

async function upload(request: Request, url: URL, env: Env, storage: Storage, origin: string | null): Promise<Response> {
  const token = bearer(request);
  if (!token) return fail(401, 'not_signed_in', origin);

  const space = url.searchParams.get('space') ?? '';
  const kind = url.searchParams.get('kind') ?? '';
  const mime = (request.headers.get('Content-Type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (!UUID.test(space) || !KINDS.has(kind)) return fail(400, 'bad_request', origin);
  if (!MIMES.has(mime)) return fail(415, 'unsupported_type', origin);

  // Muheez, 16 Dec: a note for the whole Space. The app asks for it only where it told the member so.
  const visibility = url.searchParams.get('visibility') ?? 'private';
  if (visibility !== 'private' && !(visibility === 'space' && SPACE_KINDS.has(kind))) return fail(400, 'bad_request', origin);

  const isVoice = VOICE_KINDS.has(kind);
  if (isVoice !== mime.startsWith('audio/') || (kind === 'post_image' && !mime.startsWith('image/'))) return fail(415, 'unsupported_type', origin);
  const claimed = isVoice ? Math.round(Number(url.searchParams.get('seconds'))) : null;
  if (isVoice && (!Number.isFinite(claimed) || (claimed ?? 0) < 1 || (claimed ?? 0) > MAX_VOICE_SECONDS)) {
    return fail(400, 'bad_duration', origin);
  }
  if (!env.SUPABASE_SERVICE_KEY) return fail(503, 'uploads_unavailable', origin);

  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (declared > MAX_BYTES) return fail(413, 'too_large', origin);
  const body = await request.arrayBuffer();
  if (body.byteLength === 0) return fail(400, 'empty_file', origin);
  if (body.byteLength > MAX_BYTES) return fail(413, 'too_large', origin);
  if (!contentMatches(mime, body)) return fail(415, 'content_mismatch', origin);

  // AUD-02: a voice note's length is read from the file when the file says it; either way it needs
  // enough bytes for that length (a 1-byte "5-minute note" is refused).
  let seconds: number | null = null;
  if (isVoice) {
    const measured = voiceSeconds(mime, new Uint8Array(body));
    // The file's own length, unless the app's clock is only a little longer (CLOCK_SLACK_SECONDS).
    seconds = measured === null || (claimed !== null && claimed >= measured && claimed - measured <= CLOCK_SLACK_SECONDS)
      ? claimed
      : Math.round(measured);
    // TEN-MINUTES: a file can run a fraction past the app's 10:00 (its last buffer, an iPhone's MP4 container). Up to a second
    // over is the limit itself, so a full note isn't refused for it.
    if (seconds !== null && seconds > MAX_VOICE_SECONDS && measured !== null && measured <= MAX_VOICE_SECONDS + 1) seconds = MAX_VOICE_SECONDS;
    if (seconds === null || seconds < 1 || seconds > MAX_VOICE_SECONDS) return fail(400, 'bad_duration', origin);
    if (body.byteLength < seconds * MIN_VOICE_BYTES_PER_SECOND) return fail(400, 'too_small_for_length', origin);
  }

  // Who she is, from Supabase Auth (not from anything she sends).
  const owner = await memberOf(env, token);
  if (!owner) return fail(401, 'not_signed_in', origin);

  // 1. The row: the database checks she's in the Space, her rate limit and the switch, and sets the key.
  const created = await serviceRpc(env, 'create_uploaded_file', {
    p_id: crypto.randomUUID(), p_owner: owner, p_space: space, p_kind: kind, p_mime: mime,
    p_size: body.byteLength, p_seconds: seconds, p_visibility: visibility,
  });
  if (!created.ok) return restFailure(created, origin);
  const row = (await created.json()) as { id: string; r2_key: string } & Record<string, unknown>;
  if (!row?.id || !row.r2_key) return fail(502, 'database_error', origin);

  // 2. The bytes, under the key the database chose. If they don't store, the row goes too.
  const stored = await storage.put(row.r2_key, body, mime);
  if (!stored) {
    await serviceRpc(env, 'discard_uploaded_file', { p_id: row.id }).catch(() => null);
    return fail(502, 'storage_error', origin);
  }
  // 3. Only now can it be handed in (submit_miss_item needs stored_at).
  const marked = await serviceRpc(env, 'file_stored', { p_id: row.id }).catch(() => null);
  if (!marked?.ok) return fail(502, 'database_error', origin);

  const { r2_key: _key, ...file } = row;
  void _key;
  return json(201, file, origin);
}

async function link(request: Request, id: string, env: Env, storage: Storage, origin: string | null): Promise<Response> {
  const token = bearer(request);
  if (!token) return fail(401, 'not_signed_in', origin);
  if (!UUID.test(id)) return fail(404, 'not_found', origin);

  // RLS returns the row only to people allowed to see the file. Anyone else gets "not found".
  const found = await rest(env, token, `files?id=eq.${id}&select=id,r2_key`);
  if (!found.ok) return restFailure(found, origin);
  const [row] = (await found.json()) as Array<{ id: string; r2_key: string }>;
  if (!row) return fail(404, 'not_found', origin);

  const url = await storage.signedGetUrl(row.r2_key, LINK_SECONDS);
  return json(200, { url, expiresAt: new Date(Date.now() + LINK_SECONDS * 1000).toISOString() }, origin);
}

/**
 * The file's bytes, for the member's own data download (G-10). The bucket doesn't let browsers
 * read it directly, so the download goes through here, with the same RLS check as a link.
 */
async function content(request: Request, id: string, env: Env, storage: Storage, origin: string | null): Promise<Response> {
  const token = bearer(request);
  if (!token) return fail(401, 'not_signed_in', origin);
  if (!UUID.test(id)) return fail(404, 'not_found', origin);
  const found = await rest(env, token, `files?id=eq.${id}&select=id,r2_key,mime`);
  if (!found.ok) return restFailure(found, origin);
  const [row] = (await found.json()) as Array<{ id: string; r2_key: string; mime: string }>;
  if (!row) return fail(404, 'not_found', origin);
  return fileResponse(row, storage, origin);
}

async function communityMedia(request: Request, post: string, env: Env, storage: Storage, origin: string | null, index = 0): Promise<Response> {
  const token = bearer(request);
  if (!token) return fail(401, 'not_signed_in', origin);
  if (!UUID.test(post) || !Number.isInteger(index) || index < 0 || index > 3) return fail(404, 'not_found', origin);
  // Dec-54: photo n of a post (0 is the first, as before; 1 to 3 the extra photos).
  const found = await rest(env, token, index === 0 ? 'rpc/community_media' : 'rpc/community_media_at', {
    method: 'POST',
    body: JSON.stringify(index === 0 ? { p_post: post } : { p_post: post, p_index: index }),
  });
  if (!found.ok) return restFailure(found, origin);
  const row = await found.json() as { r2_key: string; mime: string } | null;
  return row ? fileResponse(row, storage, origin) : fail(404, 'not_found', origin);
}

async function fileResponse(row: { r2_key: string; mime: string }, storage: Storage, origin: string | null): Promise<Response> {
  const object = await storage.get(row.r2_key);
  if (!object) return fail(404, 'not_found', origin);
  return new Response(object.body, {
    status: 200,
    headers: {
      'Content-Type': row.mime,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(object.size !== null ? { 'Content-Length': String(object.size) } : {}),
      ...cors(origin),
    },
  });
}

export async function handle(request: Request, env: Env, storage: Storage): Promise<Response> {
  const url = new URL(request.url);
  const origin = allowedOrigin(request.headers.get('Origin'), env);

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  if (request.headers.get('Origin') && !origin) return fail(403, 'origin_not_allowed', null);

  if (url.pathname === '/v1/health' && request.method === 'GET') {
    // Bug 4 (6 Dec): also prove Supabase accepts the Worker's key (a boolean only), for the deploy's smoke step.
    const auth = await fetch(`${env.SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: env.SUPABASE_ANON_KEY } }).catch(() => null);
    // AUD-02: and that the service key records uploads (a boolean only).
    const service = env.SUPABASE_SERVICE_KEY
      ? await fetch(`${env.SUPABASE_URL}/rest/v1/`, { headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` } }).catch(() => null)
      : null;
    return json(200, { ok: true, db_key: auth?.status === 200, service_key: service?.status === 200 }, origin);
  }
  if (url.pathname === '/v1/files' && request.method === 'POST') return upload(request, url, env, storage, origin);
  const linkMatch = /^\/v1\/files\/([^/]+)\/link$/.exec(url.pathname);
  if (linkMatch && request.method === 'GET') return link(request, linkMatch[1] ?? '', env, storage, origin);
  const communityMatch = /^\/v1\/community\/([^/]+)\/media$/.exec(url.pathname);
  if (communityMatch && request.method === 'GET') {
    return communityMedia(request, communityMatch[1] ?? '', env, storage, origin, Number(url.searchParams.get('n') ?? '0'));
  }
  const contentMatch = /^\/v1\/files\/([^/]+)\/content$/.exec(url.pathname);
  if (contentMatch && request.method === 'GET') return content(request, contentMatch[1] ?? '', env, storage, origin);

  return fail(404, 'not_found', origin);
}
