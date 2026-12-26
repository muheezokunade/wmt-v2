// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { oggOpusToWebm } from '../../../src/lib/opus/container';
import { LINK_SECONDS, MAX_BYTES, handle, type Env, type Storage } from './handler';

const env: Env = {
  SUPABASE_URL: 'https://db.example.test',
  SUPABASE_ANON_KEY: 'anon',
  SUPABASE_SERVICE_KEY: 'service',
  R2_ACCOUNT_ID: 'acct',
  R2_BUCKET: 'wmt-v2-files-staging',
  ALLOWED_ORIGINS: 'http://localhost:5173',
  ALLOW_PREVIEW_ORIGINS: 'true',
  R2_ACCESS_KEY_ID: 'id',
  R2_SECRET_ACCESS_KEY: 'secret',
};

const SPACE = '11111111-1111-4111-8111-111111111111';
const FILE = '22222222-2222-4222-8222-222222222222';
const KEY = `${SPACE}/reflection_note/${FILE}`;
const MEMBER = '33333333-3333-4333-8333-333333333333';
const OUTSIDER = '44444444-4444-4444-8444-444444444444';

/**
 * Stands in for Supabase: Auth knows "member" and "outsider"; the Worker's service-role functions
 * record a file only for a member of the Space (AUD-02); a "member" token sees the file.
 */
function fakeSupabase(fetchMock: ReturnType<typeof vi.fn>) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get('Authorization');
    if (url.endsWith('/auth/v1/user')) {
      if (auth === 'Bearer member') return new Response(JSON.stringify({ id: MEMBER }), { status: 200 });
      if (auth === 'Bearer outsider') return new Response(JSON.stringify({ id: OUTSIDER }), { status: 200 });
      return new Response('{"msg":"invalid JWT"}', { status: 401 });
    }
    if (url.includes('/rest/v1/rpc/create_uploaded_file')) {
      if (auth !== 'Bearer service') return new Response('{"code":"42501"}', { status: 403 });
      const a = JSON.parse(String(init?.body));
      if (a.p_owner !== MEMBER) return new Response('{"code":"42501","message":"not_allowed"}', { status: 403 });
      return new Response(JSON.stringify({ id: FILE, r2_key: KEY, kind: a.p_kind, mime: a.p_mime, size_bytes: a.p_size,
        duration_seconds: a.p_seconds, visibility: a.p_visibility }), { status: 200 });
    }
    if (url.includes('/rest/v1/rpc/file_stored') || url.includes('/rest/v1/rpc/discard_uploaded_file')) {
      return new Response(null, { status: auth === 'Bearer service' ? 204 : 403 });
    }
    if (auth === 'Bearer expired') return new Response('{"code":"PGRST301"}', { status: 401 });
    if (url.includes(`files?id=eq.${FILE}`)) {
      return new Response(JSON.stringify(auth === 'Bearer member' ? [{ id: FILE, r2_key: KEY }] : []), { status: 200 });
    }
    return new Response('[]', { status: 200 });
  });
}

function storage(): Storage & { put: ReturnType<typeof vi.fn>; signedGetUrl: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn> } {
  return {
    put: vi.fn(async () => true),
    get: vi.fn(async () => ({ body: new TextEncoder().encode('opus-bytes').buffer, contentType: 'audio/webm', size: 10 })),
    signedGetUrl: vi.fn(async (key: string, seconds: number) => `https://r2.example.test/${key}?X-Amz-Expires=${seconds}&sig=x`),
  };
}

/** Real files start with their format's signature; the rest of the bytes don't matter here. */
function withHeader(header: number[] | string, size = 64): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set(typeof header === 'string' ? [...header].map((c) => c.charCodeAt(0)) : header);
  return bytes;
}
const WEBM = [0x1a, 0x45, 0xdf, 0xa3];
const fiveMinuteNote = withHeader(WEBM, 912_000);

function uploadRequest(token: string | null, { body = fiveMinuteNote, seconds = '300', type = 'audio/webm;codecs=opus' } = {}) {
  return new Request(`https://files.example.test/v1/files?space=${SPACE}&kind=reflection_note&seconds=${seconds}`, {
    method: 'POST',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': type, Origin: 'http://localhost:5173' },
    body,
  });
}

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  fakeSupabase(fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

/** The database refuses the next upload record with this answer. */
function refuseCreate(answer: Response) {
  const real = fetchMock.getMockImplementation() as (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input).includes('/rpc/create_uploaded_file') ? answer : real(input, init));
}

describe('upload', () => {
  it('stores a 5-minute note under the key the database chose, for a member of the Space', async () => {
    const r2 = storage();
    const response = await handle(uploadRequest('member'), env, r2);
    expect(response.status).toBe(201);
    expect(r2.put).toHaveBeenCalledWith(KEY, expect.any(ArrayBuffer), 'audio/webm');
    const body = await response.json();
    expect(body).toMatchObject({ id: FILE, size_bytes: 912_000, duration_seconds: 300 });
    expect(body).not.toHaveProperty('r2_key');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
  });

  it('refuses without sign-in, and stores nothing', async () => {
    const r2 = storage();
    expect((await handle(uploadRequest(null), env, r2)).status).toBe(401);
    expect((await handle(uploadRequest('expired'), env, r2)).status).toBe(401);
    expect(r2.put).not.toHaveBeenCalled();
  });

  it('refuses when RLS says no (not in the Space), and stores nothing', async () => {
    const r2 = storage();
    expect((await handle(uploadRequest('outsider'), env, r2)).status).toBe(403);
    expect(r2.put).not.toHaveBeenCalled();
  });

  it('F-11: passes the database rate limit on as 429 with Retry-After, and stores nothing', async () => {
    refuseCreate(new Response(JSON.stringify({ code: 'PT429', message: 'slow_down', details: 'file_upload_member', hint: 'Try again in 3600 seconds' }), { status: 429 }));
    const store = storage();
    const res = await handle(uploadRequest('member'), env, store);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'slow_down' });
    expect(res.headers.get('Retry-After')).toBe('3600');
    expect(res.headers.get('Access-Control-Expose-Headers')).toContain('Retry-After');
    expect(store.put).not.toHaveBeenCalled();
  });

  it('F-13: when uploads are paused, says so with 503 and stores nothing', async () => {
    refuseCreate(new Response(JSON.stringify({ code: 'PT503', message: 'feature_paused', details: 'file_uploads' }), { status: 503 }));
    const store = storage();
    const res = await handle(uploadRequest('member'), env, store);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'feature_paused' });
    expect(store.put).not.toHaveBeenCalled();
  });

  it('refuses notes over 5 minutes, files over 10 MB and other types', async () => {
    const r2 = storage();
    expect((await handle(uploadRequest('member', { seconds: '601' }), env, r2)).status).toBe(400);
    expect((await handle(uploadRequest('member', { body: withHeader(WEBM, 10 * 1024 * 1024 + 1) }), env, r2)).status).toBe(413);
    expect((await handle(uploadRequest('member', { type: 'text/html' }), env, r2)).status).toBe(415);
    expect((await handle(uploadRequest('member', { type: 'image/png' }), env, r2)).status).toBe(415);
    expect(r2.put).not.toHaveBeenCalled();
  });
});

describe('a voice note for the whole Space', () => {
  const upload = (query: string, type = 'audio/webm') => handle(new Request(`https://files.example.test/v1/files?space=${SPACE}&seconds=300&${query}`, {
    method: 'POST', headers: { Authorization: 'Bearer member', 'Content-Type': type, Origin: 'http://localhost:5173' }, body: fiveMinuteNote,
  }), env, storage());
  const saved = () => JSON.parse(String(vi.mocked(fetch).mock.calls.filter((c) => String(c[0]).includes('/rpc/create_uploaded_file')).at(-1)?.[1]?.body)) as Record<string, unknown>;

  it('is saved as one only when the app asks, and only for the two missed-day notes', async () => {
    expect((await upload('kind=reflection_note&visibility=space')).status).toBe(201);
    expect(saved()).toMatchObject({ p_kind: 'reflection_note', p_visibility: 'space' });
    expect((await upload('kind=buddy_note&visibility=space')).status).toBe(201);
    expect(saved()).toMatchObject({ p_kind: 'buddy_note', p_visibility: 'space' });
    expect((await upload('kind=reflection_note')).status).toBe(201);
    expect(saved()).toMatchObject({ p_visibility: 'private' });
    expect((await upload('kind=journal_note&visibility=space')).status).toBe(400);
    expect((await upload('kind=community_voice_note&visibility=space')).status).toBe(400);
    expect((await upload('kind=reflection_note&visibility=everyone')).status).toBe(400);
  });
});

describe('F-19: an upload must be the kind of file it says it is', () => {
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const JPEG = [0xff, 0xd8, 0xff, 0xe0];
  const WEBP = [...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0)));
  const MP4 = [0, 0, 0, 0x20, ...[...'ftyp'].map((c) => c.charCodeAt(0))];
  const send = (kind: string, type: string, body: Uint8Array, seconds = '30') =>
    new Request(`https://files.example.test/v1/files?space=${SPACE}&kind=${kind}&seconds=${seconds}`, {
      method: 'POST',
      headers: { Authorization: 'Bearer member', 'Content-Type': type },
      body,
    });
  const html = withHeader('<!doctype html><script>alert(1)</script>');

  it('refuses a web page labelled as a photo, a proof or a voice note, and stores nothing', async () => {
    const r2 = storage();
    for (const [kind, type] of [['post_image', 'image/png'], ['donation_proof', 'image/jpeg'], ['donation_proof', 'application/pdf'], ['reflection_note', 'audio/webm']]) {
      const response = await handle(send(kind!, type!, html), env, r2);
      expect(response.status, `${kind} as ${type}`).toBe(415);
      expect(await response.json()).toEqual({ error: 'content_mismatch' });
    }
    expect(r2.put).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses one real format labelled as another', async () => {
    const r2 = storage();
    expect((await handle(send('post_image', 'image/png', withHeader(JPEG)), env, r2)).status).toBe(415);
    expect((await handle(send('reflection_note', 'audio/ogg', withHeader(WEBM)), env, r2)).status).toBe(415);
    expect(r2.put).not.toHaveBeenCalled();
  });

  it('PAUSE-REQUEST-PHOTO: takes a pause photo (an image or a PDF) and refuses a voice note labelled as one', async () => {
    const r2 = storage();
    for (const [type, body] of [['image/jpeg', withHeader(JPEG)], ['image/png', withHeader(PNG)], ['application/pdf', withHeader('%PDF-1.7')]] as const) {
      expect((await handle(send('pause_photo', type, body), env, r2)).status, `pause_photo as ${type}`).toBe(201);
    }
    expect((await handle(send('pause_photo', 'audio/webm', withHeader(WEBM, 30 * 600)), env, r2)).status).toBe(415);
  });

  it('takes every real format the app sends', async () => {
    const r2 = storage();
    const real: Array<[string, string, Uint8Array]> = [
      ['post_image', 'image/png', withHeader(PNG)],
      ['post_image', 'image/jpeg', withHeader(JPEG)],
      ['post_image', 'image/webp', withHeader(WEBP)],
      ['donation_proof', 'application/pdf', withHeader('%PDF-1.7')],
      ['reflection_note', 'audio/webm', withHeader(WEBM, 30 * 600)],
      ['buddy_note', 'audio/ogg', withHeader('OggS', 30 * 600)],
      ['journal_note', 'audio/mp4', withHeader(MP4, 30 * 600)],
    ];
    for (const [kind, type, body] of real) expect((await handle(send(kind, type, body), env, r2)).status, `${kind} as ${type}`).toBe(201);
    expect(r2.put).toHaveBeenCalledTimes(real.length);
  });
});

describe('download link', () => {
  const linkRequest = (token: string | null) =>
    new Request(`https://files.example.test/v1/files/${FILE}/link`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });

  it('gives an allowed member a 10-minute link', async () => {
    const r2 = storage();
    const response = await handle(linkRequest('member'), env, r2);
    expect(response.status).toBe(200);
    expect(r2.signedGetUrl).toHaveBeenCalledWith(KEY, LINK_SECONDS);
    expect(LINK_SECONDS).toBe(600);
    expect((await response.json()).url).toContain('X-Amz-Expires=600');
  });

  it('answers "not found" to anyone RLS hides the file from', async () => {
    const r2 = storage();
    expect((await handle(linkRequest('other-member'), env, r2)).status).toBe(404);
    expect((await handle(linkRequest(null), env, r2)).status).toBe(401);
    expect(r2.signedGetUrl).not.toHaveBeenCalled();
  });
});

describe('file content (G-10 data download)', () => {
  const contentRequest = (token: string | null) =>
    new Request(`https://files.example.test/v1/files/${FILE}/content`, {
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), Origin: 'http://localhost:5173' },
    });

  it('sends the file to someone RLS lets see it', async () => {
    const r2 = storage();
    fetchMock.mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get('Authorization');
      return new Response(JSON.stringify(auth === 'Bearer member' ? [{ id: FILE, r2_key: KEY, mime: 'audio/webm' }] : []), { status: 200 });
    });
    const response = await handle(contentRequest('member'), env, r2);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('audio/webm');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
    expect(await response.text()).toBe('opus-bytes');
    expect(r2.get).toHaveBeenCalledWith(KEY);
  });

  it('answers "not found" to anyone else, and needs sign-in', async () => {
    const r2 = storage();
    fetchMock.mockImplementation(async () => new Response('[]', { status: 200 }));
    expect((await handle(contentRequest('other'), env, r2)).status).toBe(404);
    expect((await handle(contentRequest(null), env, r2)).status).toBe(401);
    expect(r2.get).not.toHaveBeenCalled();
  });
});

describe('origins', () => {
  it('production allows only the app, never pull request previews', async () => {
    const production: Env = {
      ...env,
      R2_BUCKET: 'wmt-v2-files',
      ALLOWED_ORIGINS: 'https://app.wemovetomorrow.com,https://wmt-v2.pages.dev',
      ALLOW_PREVIEW_ORIGINS: undefined,
    };
    const from = (origin: string) =>
      handle(new Request('https://files.example.test/v1/health', { headers: { Origin: origin } }), production, storage());
    expect((await from('https://app.wemovetomorrow.com')).status).toBe(200);
    expect((await from('https://wmt-v2.pages.dev')).status).toBe(200);
    expect((await from('https://f-07-voice-notes.wmt-v2.pages.dev')).status).toBe(403);
    expect((await from('http://localhost:5173')).status).toBe(403);
  });

  it('staging allows previews and localhost, and refuses other sites', async () => {
    const r2 = storage();
    const from = (origin: string) =>
      handle(new Request('https://files.example.test/v1/health', { headers: { Origin: origin } }), env, r2);
    expect((await from('https://f-07-voice-notes.wmt-v2.pages.dev')).status).toBe(200);
    expect((await from('http://localhost:5173')).status).toBe(200);
    expect((await from('https://evil.example')).status).toBe(403);
    expect((await from('https://wmt-v2.pages.dev.evil.example')).status).toBe(403);
  });
});

describe('Community media', () => {
  const request = (token: string) => new Request(`https://files.example.test/v1/community/${FILE}/media`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  it('serves bytes only after a post-scoped check with the viewer’s JWT', async () => {
    const r2 = storage();
    fetchMock.mockResolvedValueOnce(Response.json(null));
    expect((await handle(request('outsider'), env, r2)).status).toBe(404);
    expect(r2.get).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(Response.json({ r2_key: KEY, mime: 'audio/webm' }));
    const response = await handle(request('member'), env, r2);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.text()).toBe('opus-bytes');
    expect(r2.signedGetUrl).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenLastCalledWith(
      'https://db.example.test/rest/v1/rpc/community_media',
      expect.objectContaining({ body: JSON.stringify({ p_post: FILE }), headers: expect.objectContaining({ Authorization: 'Bearer member' }) }),
    );
  });

  it('rejects PDFs for post photos', async () => {
    const r2 = storage();
    const input = new Request(`https://files.example.test/v1/files?space=${SPACE}&kind=post_image`, {
      method: 'POST',
      headers: { Authorization: 'Bearer member', 'Content-Type': 'application/pdf' },
      body: new Uint8Array([1]),
    });
    expect((await handle(input, env, r2)).status).toBe(415);
    expect(r2.put).not.toHaveBeenCalled();
  });
});

describe('Bug 4 (6 Dec): health proves the Supabase key', () => {
  it('says whether Supabase accepts the Worker’s key, as a boolean', async () => {
    const env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_ANON_KEY: 'anon', R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's',
      R2_BUCKET: 'b', ALLOWED_ORIGINS: '', ALLOW_PREVIEW_ORIGINS: 'true' } as unknown as Parameters<typeof handle>[1];
    const r2 = { put: async () => true, get: async () => null, signedGetUrl: async () => '' };
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    expect(await (await handle(new Request('https://files.example.test/v1/health'), env, r2)).json()).toMatchObject({ ok: true, db_key: true });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"message":"Invalid API key"}', { status: 401 })));
    expect(await (await handle(new Request('https://files.example.test/v1/health'), env, r2)).json()).toMatchObject({ ok: true, db_key: false });
    vi.unstubAllGlobals();
  });
});

describe('Dec-54: photo n of a Community post', () => {
  it('asks community_media_at for photos 2 to 4, and refuses anything else', async () => {
    const env2 = { SUPABASE_URL: 'https://db.example.test', SUPABASE_ANON_KEY: 'anon', R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's',
      R2_BUCKET: 'b', ALLOWED_ORIGINS: '', ALLOW_PREVIEW_ORIGINS: 'true' } as unknown as Parameters<typeof handle>[1];
    const r2 = { put: async () => true, get: async () => ({ body: new ArrayBuffer(3), contentType: 'image/jpeg', size: 3 }), signedGetUrl: async () => '' };
    const calls: Array<{ url: string; body: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: String(init?.body ?? '') });
      return Response.json({ r2_key: 'space/post_image/x', mime: 'image/jpeg' });
    }));
    const post = '0f000000-0000-4000-8000-000000000001';
    const get = (n: string) => handle(new Request(`https://files.example.test/v1/community/${post}/media?n=${n}`, { headers: { Authorization: 'Bearer t' } }), env2, r2);
    expect((await get('2')).status).toBe(200);
    expect(calls.at(-1)).toMatchObject({ url: 'https://db.example.test/rest/v1/rpc/community_media_at', body: JSON.stringify({ p_post: post, p_index: 2 }) });
    expect((await get('0')).status).toBe(200);
    expect(calls.at(-1)?.url).toBe('https://db.example.test/rest/v1/rpc/community_media');
    expect((await get('4')).status).toBe(404);
    vi.unstubAllGlobals();
  });
});

/** An Ogg Opus recording of `seconds`, 20 ms packets of `packetBytes` each. */
function oggOpus(seconds: number, packetBytes = 60): Uint8Array {
  const page = (granule: bigint, body: Uint8Array, seq: number) => {
    const p = new Uint8Array(28 + body.length);
    p.set([0x4f, 0x67, 0x67, 0x53, 0, 0]);
    new DataView(p.buffer).setBigUint64(6, granule, true);
    new DataView(p.buffer).setUint32(18, seq, true);
    p[26] = 1; p[27] = body.length; p.set(body, 28);
    return p;
  };
  const head = new Uint8Array(19); head.set([...'OpusHead'].map((c) => c.charCodeAt(0))); head[8] = 1; head[9] = 1;
  new DataView(head.buffer).setUint16(10, 312, true); new DataView(head.buffer).setUint32(12, 48000, true);
  const tags = new Uint8Array([...'OpusTags'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0, 0, 0, 0, 0]));
  const pages = [page(0n, head, 0), page(0n, tags, 1)];
  const n = Math.round(seconds * 50);
  for (let i = 1; i <= n; i += 1) { const b = new Uint8Array(packetBytes); b[0] = 0xf8; pages.push(page(BigInt(312 + i * 960), b, i + 1)); }
  const out = new Uint8Array(pages.reduce((t, p) => t + p.length, 0));
  let at = 0; for (const p of pages) { out.set(p, at); at += p.length; }
  return out;
}

describe('AUD-02: an upload is recorded by the Worker, with a length it can trust', () => {
  const created = () => vi.mocked(fetch).mock.calls.filter((c) => String(c[0]).includes('/rpc/create_uploaded_file'));
  const called = (name: string) => vi.mocked(fetch).mock.calls.filter((c) => String(c[0]).includes(`/rpc/${name}`)).length;

  it('records it with the service key, for the member Supabase Auth says she is, then marks it stored', async () => {
    const r2 = storage();
    expect((await handle(uploadRequest('member'), env, r2)).status).toBe(201);
    const [url, init] = created()[0]!;
    expect(String(url)).toBe('https://db.example.test/rest/v1/rpc/create_uploaded_file');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer service');
    expect(JSON.parse(String(init?.body))).toMatchObject({ p_owner: MEMBER, p_space: SPACE, p_kind: 'reflection_note', p_size: 912_000, p_seconds: 300 });
    expect(called('file_stored')).toBe(1);
    expect(called('discard_uploaded_file')).toBe(0);
  });

  it('refuses the re-audit\'s note: a tiny file that says it is 5 minutes, and records nothing', async () => {
    const r2 = storage();
    const response = await handle(uploadRequest('member', { body: withHeader(WEBM, 1_000) }), env, r2);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'too_small_for_length' });
    expect(created()).toHaveLength(0);
    expect(r2.put).not.toHaveBeenCalled();
  });

  it('takes the length from the file, not from ?seconds=', async () => {
    const { webm } = oggOpusToWebm(oggOpus(12.5));
    const response = await handle(uploadRequest('member', { body: webm, seconds: '300' }), env, storage());
    expect(response.status).toBe(201);
    const seconds = JSON.parse(String(created()[0]![1]?.body)).p_seconds as number;
    expect(seconds).toBeGreaterThanOrEqual(12);
    expect(seconds).toBeLessThanOrEqual(13); // the file's 12.5 s, never the claimed 300
    // An Ogg file's own length too.
    const ogg = await handle(uploadRequest('member', { body: oggOpus(20), seconds: '300', type: 'audio/ogg' }), env, storage());
    expect(ogg.status).toBe(201);
    expect(JSON.parse(String(created()[1]![1]?.body)).p_seconds).toBe(20);
  });

  it('takes a full 10 minutes (Muheez, 24 Dec), and nothing longer', async () => {
    const full = oggOpusToWebm(oggOpus(600)).webm;
    expect((await handle(uploadRequest('member', { body: full, seconds: '600' }), env, storage())).status).toBe(201);
    expect(JSON.parse(String(created()[0]![1]?.body)).p_seconds).toBe(600);
    const longer = oggOpusToWebm(oggOpus(605)).webm;
    expect((await handle(uploadRequest('member', { body: longer, seconds: '600' }), env, storage())).status).toBe(400);
  });

  it('keeps the app\'s clock when the file is a little shorter: a full 5:00 note measured at 299.4 s still counts', async () => {
    const { webm } = oggOpusToWebm(oggOpus(299.4));
    expect((await handle(uploadRequest('member', { body: webm, seconds: '300' }), env, storage())).status).toBe(201);
    expect(JSON.parse(String(created()[0]![1]?.body)).p_seconds).toBe(300);
    // But never more than a few seconds over what the file holds.
    const { webm: short } = oggOpusToWebm(oggOpus(290));
    expect((await handle(uploadRequest('member', { body: short, seconds: '300' }), env, storage())).status).toBe(201);
    expect(JSON.parse(String(created()[1]![1]?.body)).p_seconds).toBe(290);
  });

  it('takes the app\'s clock for an older iPhone\'s MP4 that says its length is 0, if the size fits', async () => {
    const header = new Uint8Array([0, 0, 0, 0x0c, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]);
    const moov = new Uint8Array(8 + 8 + 100);
    const v = new DataView(moov.buffer);
    v.setUint32(0, moov.length); moov.set([0x6d, 0x6f, 0x6f, 0x76], 4);
    v.setUint32(8, 108); moov.set([0x6d, 0x76, 0x68, 0x64], 12); v.setUint32(16 + 12, 1000); // timescale 1000, duration 0
    const body = new Uint8Array(header.length + moov.length + 30 * 3_000);
    body.set(header); body.set(moov, header.length);
    const response = await handle(uploadRequest('member', { body, seconds: '30', type: 'audio/mp4' }), env, storage());
    expect(response.status).toBe(201);
    expect(JSON.parse(String(created()[0]![1]?.body)).p_seconds).toBe(30);
  });

  // TEN-MINUTES (Claude 5, #830, 24 Dec): an iPhone that records with the browser's own recorder writes MP4 in 1-second parts.
  // A note brought back after a closed tab is those parts end to end, never finished: its moov says 0 (fragmented MP4), or the
  // moov that a finished file writes last is missing, and the last part may stop in the middle of a box. The Worker can't read a
  // length from either, so it takes the app's clock when the size fits, as for the 0 above. A note of 10:00 goes through too.
  describe('an iPhone MP4 cut off part way', () => {
    const boxOf = (type: string, body: Uint8Array) => {
      const out = new Uint8Array(8 + body.length);
      new DataView(out.buffer).setUint32(0, out.length);
      out.set([...type].map((c) => c.charCodeAt(0)), 4);
      out.set(body, 8);
      return out;
    };
    const join = (parts: Uint8Array[]) => {
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) { out.set(p, at); at += p.length; }
      return out;
    };
    const ftyp = boxOf('ftyp', new Uint8Array([0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]));
    const mvhd = (() => { const body = new Uint8Array(100); new DataView(body.buffer).setUint32(12, 1000); return boxOf('mvhd', body); })(); // duration 0
    // One second at 64 kbit/s, as a moof and an mdat.
    const second = () => join([boxOf('moof', new Uint8Array(40)), boxOf('mdat', new Uint8Array(8_000))]);
    const cut = (seconds: number, withMoov: boolean) => {
      const parts = [ftyp, ...(withMoov ? [boxOf('moov', join([mvhd, boxOf('mvex', new Uint8Array(32))]))] : [])];
      for (let i = 0; i < seconds; i++) parts.push(second());
      const whole = join(parts);
      return whole.slice(0, whole.length - 3_000); // the last part stops inside its mdat
    };

    it.each([
      ['fragmented, its moov saying 0', true, 45],
      ['with no moov at all', false, 45],
      ['fragmented, the full 10:00', true, 600],
    ])('%s: taken at the app\'s clock', async (_, withMoov, seconds) => {
      const body = cut(seconds, withMoov);
      const response = await handle(uploadRequest('member', { body, seconds: String(seconds), type: 'audio/mp4' }), env, storage());
      expect(response.status).toBe(201);
      expect(JSON.parse(String(created()[0]![1]?.body)).p_seconds).toBe(seconds);
    });

    it('but a cut-off file too small for the length the app says is still refused, and the note stays on the phone', async () => {
      const body = cut(10, true);
      const response = await handle(uploadRequest('member', { body, seconds: '600', type: 'audio/mp4' }), env, storage());
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: 'too_small_for_length' });
    });
  });

  // TEN-MINUTES (Reviewer, #830, 24 Dec): an iPhone records MP4 and may not keep to the bitrate asked for. A full 10:00 at 64 kbit/s
  // (about 4.8 MB) goes through every limit, and so does one at the 128 kbit/s an iPhone may choose (9.6 MB). Its file can run a
  // fraction past the app's 10:00 (the last buffer, the container): up to a second over is 10 minutes, not refused.
  it('a 10-minute iPhone note at 64 or 128 kbit/s is taken, even when its file runs a fraction past 10:00', async () => {
    const iphone = (seconds: number, kbps: number) => {
      const header = new Uint8Array([0, 0, 0, 0x0c, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]);
      const moov = new Uint8Array(8 + 8 + 100);
      const v = new DataView(moov.buffer);
      v.setUint32(0, moov.length); moov.set([0x6d, 0x6f, 0x6f, 0x76], 4);
      v.setUint32(8, 108); moov.set([0x6d, 0x76, 0x68, 0x64], 12); v.setUint32(16 + 12, 1000); v.setUint32(16 + 16, Math.round(seconds * 1000));
      const body = new Uint8Array(Math.round((600 * kbps * 1000) / 8));
      body.set(header); body.set(moov, header.length);
      return body;
    };
    const cases: Array<[number, number]> = [[600, 64], [600.4, 64], [600.9, 64], [600.3, 128]];
    for (const [i, [seconds, kbps]] of cases.entries()) {
      const body = iphone(seconds, kbps);
      expect(body.byteLength).toBeLessThanOrEqual(MAX_BYTES);
      const response = await handle(uploadRequest('member', { body, seconds: '600', type: 'audio/mp4' }), env, storage());
      expect(response.status).toBe(201);
      expect(JSON.parse(String(created()[i]![1]?.body)).p_seconds).toBe(600);
    }
    // More than a second over is still too long.
    expect((await handle(uploadRequest('member', { body: iphone(602, 64), seconds: '600', type: 'audio/mp4' }), env, storage())).status).toBe(400);
  });

  it('removes the record if the bytes don\'t store', async () => {
    const r2 = storage();
    r2.put.mockResolvedValueOnce(false);
    expect((await handle(uploadRequest('member'), env, r2)).status).toBe(502);
    expect(called('discard_uploaded_file')).toBe(1);
    expect(called('file_stored')).toBe(0);
  });

  it('refuses uploads, storing nothing, when the Worker has no service key', async () => {
    const r2 = storage();
    const response = await handle(uploadRequest('member'), { ...env, SUPABASE_SERVICE_KEY: undefined }, r2);
    expect(response.status).toBe(503);
    expect(r2.put).not.toHaveBeenCalled();
  });

  it('health says whether the service key works, as a boolean', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    expect(await (await handle(new Request('https://files.example.test/v1/health'), env, storage())).json()).toMatchObject({ service_key: true });
    expect(await (await handle(new Request('https://files.example.test/v1/health'), { ...env, SUPABASE_SERVICE_KEY: undefined }, storage())).json())
      .toMatchObject({ service_key: false });
  });
});
