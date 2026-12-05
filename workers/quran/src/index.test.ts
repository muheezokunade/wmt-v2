// @vitest-environment node
import { expect, it, vi, afterEach } from 'vitest';
import { allowedOrigin, handle } from './index';

afterEach(() => vi.unstubAllGlobals());

it('checks member auth before serving the edge cache and reuses the provider token', async () => {
  const requests: { url: string; headers: Headers; body: string }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    requests.push({ url, headers: new Headers(init?.headers), body: String(init?.body ?? '') });
    if (url.endsWith('/auth/v1/user')) return new Response(null, { status: 200 });
    if (url.endsWith('/oauth2/token')) return Response.json({ access_token: 'mock-provider-token', expires_in: 3600 });
    if (url.includes('/v1/')) throw new Error('unexpected request');
    return Response.json({
      verses: [{ verse_key: '112:1', juz_number: 30, text_qpc_hafs: 'fixture',
        audio: { url: 'https://verses.quran.foundation/example.mp3', segments: [[1, 0, 820], [0, 2, 820, 1500], ['x', 1, 2], [3, 900, 400]] } }],
      pagination: { next_page: null },
    });
  }));
  const entries = new Map<string, Response>();
  const cache = {
    match: async (key: Request) => entries.get(key.url)?.clone(),
    put: async (key: Request, value: Response) => { entries.set(key.url, value); },
  } as unknown as Cache;
  const context = { waitUntil: vi.fn() };
  const env = { QF_CLIENT_ID: 'mock-client', QF_CLIENT_SECRET: 'mock-secret', SUPABASE_URL: 'https://db.example.test', SUPABASE_ANON_KEY: 'mock-anon' };
  const call = (path: string, auth = true) => handle(new Request('https://worker.example.test' + path, {
    headers: { Origin: 'https://branch.wmt-v2.pages.dev', ...(auth ? { Authorization: 'Bearer app-token' } : {}) },
  }), env, context, cache);

  expect((await call('/v1/mushaf/605')).status).toBe(404);
  expect((await call('/v1/mushaf/604?reciter=7', false)).status).toBe(401);
  const result = await call('/v1/mushaf/604?reciter=7');
  expect(await result.json()).toEqual({
    page: 604, juz: 30, lines: [], verses: [{ key: '112:1', text: 'fixture', indoPak: null, translation: null, audio: 'https://verses.quran.foundation/example.mp3',
      // Word timings, numbers only; a 4-number row keeps its last three; bad rows are dropped.
      segments: [[1, 0, 820], [2, 820, 1500]] }],
  });
  expect(result.headers.get('Cache-Control')).toBe('private, no-store');
  expect((await call('/v1/mushaf/604?reciter=7', false)).status).toBe(401);
  expect((await call('/v1/mushaf/604?reciter=7')).status).toBe(200);
  expect((await call('/v1/mushaf/1?reciter=7')).status).toBe(200);
  expect(requests.filter(({ url }) => url.endsWith('/oauth2/token'))).toHaveLength(1);
  const contentCalls = requests.filter(({ url }) => url.includes('/verses/by_page/'));
  expect(contentCalls).toHaveLength(2);
  expect(contentCalls[0]?.headers.get('x-auth-token')).toBe('mock-provider-token');
  expect(contentCalls[0]?.headers.get('Authorization')).toBeNull();
  expect(requests.find(({ url }) => url.endsWith('/oauth2/token'))?.body).toContain('grant_type=client_credentials');
});

it('serves the app on Pages and on the production domains, and nothing else (#99 follow-up)', () => {
  for (const origin of ['https://wmt-v2.pages.dev', 'https://branch.wmt-v2.pages.dev', 'https://app.wemovetomorrow.com',
    'https://wemovetomorrow.com', 'https://www.wemovetomorrow.com']) expect(allowedOrigin(origin)).toBe(true);
  for (const origin of ['http://app.wemovetomorrow.com', 'https://evil.wemovetomorrow.com.example', 'https://wemovetomorrow.com.evil.test',
    'https://example.pages.dev', 'https://api.wemovetomorrow.com']) expect(allowedOrigin(origin)).toBe(false);
});

it('serves one ayah’s translation in the member’s language and its tafsir (G-16)', async () => {
  const urls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    urls.push(url);
    if (url.endsWith('/auth/v1/user')) return new Response(null, { status: 200 });
    if (url.endsWith('/oauth2/token')) return Response.json({ access_token: 'mock-provider-token', expires_in: 3600 });
    if (url.includes('/translations/131/by_ayah/2:255')) return Response.json({ translations: [{ verse_key: '2:255', text: 'Allah! There is no god except Him.' }] });
    if (url.includes('quranenc.com/api/v1/translations/list/yo')) return Response.json({ translations: [{ key: 'yoruba_mikail', version: '1.0.2', title: 'Yoruba translation' }] });
    if (url.includes('quranenc.com/api/v1/translation/aya/yoruba_mikail/2/255')) return Response.json({ result: { sura: '2', aya: '255', translation: 'Allahu, kò sí ọlọ́hun kan...', footnotes: '' } });
    if (url.includes('/tafsirs/169/by_ayah/2:255')) return Response.json({ tafsir: { text: '<p>The greatest ayah.</p>', resource_name: 'Ibn Kathir (Abridged)' } });
    throw new Error('unexpected ' + url);
  }));
  const entries = new Map<string, Response>();
  const cache = { match: async (k: Request) => entries.get(k.url)?.clone(), put: async (k: Request, v: Response) => { entries.set(k.url, v); } } as unknown as Cache;
  const env = { QF_CLIENT_ID: 'mock-client', QF_CLIENT_SECRET: 'mock-secret', SUPABASE_URL: 'https://db.example.test', SUPABASE_ANON_KEY: 'mock-anon' };
  const call = (path: string) => handle(new Request('https://worker.example.test' + path, {
    headers: { Origin: 'https://app.wemovetomorrow.com', Authorization: 'Bearer app-token' },
  }), env, { waitUntil: vi.fn() }, cache);

  expect(await (await call('/v1/ayah/2:255/translation/en')).json()).toMatchObject({ text: 'Allah! There is no god except Him.', language: 'en', source: 'Quran Foundation' });
  expect(await (await call('/v1/ayah/2:255/translation/yo')).json()).toMatchObject({ language: 'yo', source: 'QuranEnc.com', version: '1.0.2' });
  expect(await (await call('/v1/ayah/2:255/tafsir/ibn-kathir')).json()).toMatchObject({ text: '<p>The greatest ayah.</p>', language: 'en' });
  expect((await call('/v1/ayah/115:1/translation/en')).status).toBe(404);
  expect((await call('/v1/ayah/2:255/translation/fr')).status).toBe(404);
  expect((await call('/v1/ayah/2:255/tafsir/other')).status).toBe(404);
  expect((await call('/v1/mushaf/1?lang=xx')).status).toBe(400);
});
