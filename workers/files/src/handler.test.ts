// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LINK_SECONDS, handle, type Env, type Storage } from './handler';

const env: Env = {
  SUPABASE_URL: 'https://db.example.test',
  SUPABASE_ANON_KEY: 'anon',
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

/** Stands in for Supabase: a "member" token sees the file; anyone else gets what RLS gives them. */
function fakeSupabase(fetchMock: ReturnType<typeof vi.fn>) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get('Authorization');
    if (auth === 'Bearer expired') return new Response('{"code":"PGRST301"}', { status: 401 });
    if (init?.method === 'POST') {
      if (auth !== 'Bearer member') return new Response('{"code":"42501"}', { status: 403 });
      const body = JSON.parse(String(init.body));
      return new Response(JSON.stringify([{ id: FILE, r2_key: KEY, ...body }]), { status: 201 });
    }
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
    fetchMock.mockImplementationOnce(async () =>
      new Response(JSON.stringify({ code: 'PT429', message: 'slow_down', details: 'file_upload_member', hint: 'Try again in 3600 seconds' }), { status: 429 }));
    const store = storage();
    const res = await handle(uploadRequest('member'), env, store);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'slow_down' });
    expect(res.headers.get('Retry-After')).toBe('3600');
    expect(res.headers.get('Access-Control-Expose-Headers')).toContain('Retry-After');
    expect(store.put).not.toHaveBeenCalled();
  });

  it('F-13: when uploads are paused, says so with 503 and stores nothing', async () => {
    fetchMock.mockImplementationOnce(async () =>
      new Response(JSON.stringify({ code: 'PT503', message: 'feature_paused', details: 'file_uploads' }), { status: 503 }));
    const store = storage();
    const res = await handle(uploadRequest('member'), env, store);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'feature_paused' });
    expect(store.put).not.toHaveBeenCalled();
  });

  it('refuses notes over 5 minutes, files over 10 MB and other types', async () => {
    const r2 = storage();
    expect((await handle(uploadRequest('member', { seconds: '301' }), env, r2)).status).toBe(400);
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
  const saved = () => JSON.parse(String(vi.mocked(fetch).mock.calls.at(-1)?.[1]?.body)) as Record<string, unknown>;

  it('is saved as one only when the app asks, and only for the two missed-day notes', async () => {
    expect((await upload('kind=reflection_note&visibility=space')).status).toBe(201);
    expect(saved()).toMatchObject({ kind: 'reflection_note', visibility: 'space' });
    expect((await upload('kind=buddy_note&visibility=space')).status).toBe(201);
    expect(saved()).toMatchObject({ kind: 'buddy_note', visibility: 'space' });
    expect((await upload('kind=reflection_note')).status).toBe(201);
    expect(saved()).not.toHaveProperty('visibility');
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

  it('takes every real format the app sends', async () => {
    const r2 = storage();
    const real: Array<[string, string, Uint8Array]> = [
      ['post_image', 'image/png', withHeader(PNG)],
      ['post_image', 'image/jpeg', withHeader(JPEG)],
      ['post_image', 'image/webp', withHeader(WEBP)],
      ['donation_proof', 'application/pdf', withHeader('%PDF-1.7')],
      ['reflection_note', 'audio/webm', withHeader(WEBM)],
      ['buddy_note', 'audio/ogg', withHeader('OggS')],
      ['journal_note', 'audio/mp4', withHeader(MP4)],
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
    expect(await (await handle(new Request('https://files.example.test/v1/health'), env, r2)).json()).toEqual({ ok: true, db_key: true });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"message":"Invalid API key"}', { status: 401 })));
    expect(await (await handle(new Request('https://files.example.test/v1/health'), env, r2)).json()).toEqual({ ok: true, db_key: false });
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
