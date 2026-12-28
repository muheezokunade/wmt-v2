// @vitest-environment node
import { pageForAyah } from '../../../src/lib/quranIndex';
import pages from './fixtures/pages.json';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowedOrigin, handle, qfContent, qfOauth } from './index';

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
        words: [{ code_v2: 'x', text_qpc_hafs: 'fixture', page_number: Number(/by_page\/(\d+)/.exec(url)?.[1]), line_number: 5, position: 1 }],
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
    page: 604, juz: 30, lines: [[{ glyph: 'x', key: '112:1', text: 'fixture', n: 1 }]], verses: [{ key: '112:1', text: 'fixture', indoPak: null, translation: null, audio: 'https://verses.quran.foundation/example.mp3',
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
  // Tafsir has its own scope; without it every tafsir call was 403 (staging, 5 Dec).
  expect(new URLSearchParams(requests.find(({ url }) => url.endsWith('/oauth2/token'))!.body).get('scope')).toContain('content.tafsirs.read');
  expect(new URL(contentCalls[0]!.url).searchParams.get('translations')).toBe('131,85');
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
    if (url.includes('/verses/by_key/2:255?translations=131,85')) return Response.json({ verse: { verse_key: '2:255', translations: [{ resource_id: 131, text: 'Allah! There is no god except Him.' }] } });
    // Pre-live carries only Abdel Haleem (85) in English.
    if (url.includes('/verses/by_key/2:256?translations=131,85')) return Response.json({ verse: { verse_key: '2:256', translations: [{ resource_id: 85, text: 'There is no compulsion in religion.' }] } });
    if (url.includes('/verses/by_key/2:257?translations=131,85')) return Response.json({ verse: { verse_key: '2:257', translations: [] } });
    if (url.includes('/resources/tafsirs?language=ar')) return Response.json({ tafsirs: [{ id: 170, name: 'Al-Saddi', author_name: 'Saddi', slug: 'ru-tafseer-al-saddi', language_name: 'russian' }] });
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

  expect(await (await call('/v1/ayah/2:255/translation/en')).json()).toMatchObject({ text: 'Allah! There is no god except Him.', name: 'The Clear Quran · Mustafa Khattab', language: 'en', source: 'Quran Foundation' });
  expect(await (await call('/v1/ayah/2:256/translation/en')).json()).toMatchObject({ name: 'The Qur’an · M.A.S. Abdel Haleem', language: 'en' });
  const missing = await call('/v1/ayah/2:257/translation/en');
  expect([missing.status, missing.headers.get('X-Reader-Error')]).toEqual([404, 'not_available:translation']);
  // as-Sa'di only in Russian (pre-live): not shown, and not a 503.
  const sadi = await call('/v1/ayah/2:255/tafsir/sadi');
  expect([sadi.status, sadi.headers.get('X-Reader-Error')]).toEqual([404, 'not_available:tafsir']);
  expect(await (await call('/v1/ayah/2:255/translation/yo')).json()).toMatchObject({ language: 'yo', source: 'QuranEnc.com', version: '1.0.2' });
  expect(await (await call('/v1/ayah/2:255/tafsir/ibn-kathir')).json()).toMatchObject({ text: '<p>The greatest ayah.</p>', language: 'en' });
  expect((await call('/v1/ayah/115:1/translation/en')).status).toBe(404);
  expect((await call('/v1/ayah/2:255/translation/fr')).status).toBe(404);
  expect((await call('/v1/ayah/2:255/tafsir/other')).status).toBe(404);
  expect((await call('/v1/mushaf/1?lang=xx')).status).toBe(400);
});

it('says which upstream step failed, without a secret, when the reader returns 503', async () => {
  vi.resetModules();
  const { handle: fresh } = await import('./index');
  let tokenStatus = 401;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/auth/v1/user')) return new Response(null, { status: 200 });
    if (url.endsWith('/oauth2/token')) {
      return tokenStatus === 200 ? Response.json({ access_token: 'mock-provider-token', expires_in: 3600 })
        : Response.json({ error: 'invalid_client', error_description: 'mock-secret was wrong' }, { status: tokenStatus });
    }
    return new Response('{}', { status: 429 });
  }));
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const cache = { match: async () => undefined, put: async () => {} } as unknown as Cache;
  const env = { QF_CLIENT_ID: 'mock-client', QF_CLIENT_SECRET: 'mock-secret', SUPABASE_URL: 'https://db.example.test', SUPABASE_ANON_KEY: 'mock-anon' };
  const call = (path: string) => fresh(new Request('https://worker.example.test' + path, {
    headers: { Origin: 'https://wmt-v2.pages.dev', Authorization: 'Bearer app-token' },
  }), env, { waitUntil: vi.fn() }, cache);

  const refused = await call('/v1/mushaf/12');
  expect(refused.status).toBe(503);
  expect(refused.headers.get('X-Reader-Error')).toBe('oauth:401:invalid_client');
  expect(refused.headers.get('Access-Control-Expose-Headers')).toBe('X-Reader-Error, Server-Timing');
  // Errors say where the time went too (pre-live's missing pages were 0.5-2 s with no breakdown).
  expect(refused.headers.get('Server-Timing')).toMatch(/qf;dur=\d+, total;dur=\d+$/);
  tokenStatus = 200;
  expect((await call('/v1/ayah/2:71/translation/en')).headers.get('X-Reader-Error')).toBe('content:429');
  const logged = log.mock.calls.map((args) => String(args[0])).join('\n');
  expect(logged).toContain('"reason":"oauth:401:invalid_client"');
  expect(logged).not.toMatch(/mock-secret|mock-provider-token|app-token/);
  log.mockRestore();
});

it('distinguishes an unsupported pre-live page from a temporary provider error', async () => {
  vi.resetModules();
  const { handle: fresh } = await import('./index');
  let status = 404;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/auth/v1/user')) return new Response(null, { status: 200 });
    if (url.endsWith('/oauth2/token')) return Response.json({ access_token: 'mock-provider-token', expires_in: 3600 });
    return new Response(null, { status });
  }));
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const cache = { match: async () => undefined, put: vi.fn() } as unknown as Cache;
  const env = { QF_CLIENT_ID: 'mock-client', QF_CLIENT_SECRET: 'mock-secret', SUPABASE_URL: 'https://db.example.test', SUPABASE_ANON_KEY: 'mock-anon' };
  const call = () => fresh(new Request('https://worker.example.test/v1/mushaf/300', {
    headers: { Origin: 'https://wmt-v2.pages.dev', Authorization: 'Bearer app-token' },
  }), env, { waitUntil: vi.fn() }, cache);
  try {
    const missing = await call();
    expect([missing.status, missing.headers.get('X-Reader-Error')]).toEqual([404, 'not_available:page']);
    expect(log).not.toHaveBeenCalled();
    status = 502;
    const unavailable = await call();
    expect([unavailable.status, unavailable.headers.get('X-Reader-Error')]).toEqual([503, 'content:502']);
    expect(cache.put).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});

it('says where the time went, and checks a member with Supabase once a minute, not on every page (queue item 5)', async () => {
  vi.resetModules();
  const { handle: fresh } = await import('./index');
  const urls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    urls.push(url);
    if (url.endsWith('/auth/v1/user')) return new Response(null, { status: 200 });
    if (url.endsWith('/oauth2/token')) return Response.json({ access_token: 'mock-provider-token', expires_in: 3600 });
    return Response.json({ verses: [{ verse_key: '1:1', juz_number: 1, text_qpc_hafs: 'fixture', words: [{ code_v2: 'x', text_qpc_hafs: 'fixture', page_number: Number(/by_page\/(\d+)/.exec(url)?.[1]), line_number: 2, position: 1 }] }], pagination: { next_page: null } });
  }));
  const entries = new Map<string, Response>();
  const cache = {
    match: async (key: Request) => entries.get(key.url)?.clone(),
    put: async (key: Request, value: Response) => { entries.set(key.url, value); },
  } as unknown as Cache;
  const env = { QF_CLIENT_ID: 'mock-client', QF_CLIENT_SECRET: 'mock-secret', SUPABASE_URL: 'https://db.example.test', SUPABASE_ANON_KEY: 'mock-anon' };
  const call = () => fresh(new Request('https://worker.example.test/v1/mushaf/1', {
    headers: { Origin: 'https://wmt-v2.pages.dev', Authorization: 'Bearer member-token' },
  }), env, { waitUntil: (promise: Promise<unknown>) => void promise }, cache);

  const first = await call();
  expect(first.status).toBe(200);
  expect(first.headers.get('Server-Timing')).toMatch(/^auth;desc="supabase";dur=\d+, cache;desc="miss";dur=\d+, qf;dur=\d+, total;dur=\d+$/);
  await Promise.resolve();
  const second = await call();
  expect(second.headers.get('Server-Timing')).toMatch(/^auth;desc="cached";dur=\d+, cache;desc="hit";dur=\d+, total;dur=\d+$/);
  expect(second.headers.get('Timing-Allow-Origin')).toBe('https://wmt-v2.pages.dev');
  expect(urls.filter((url) => url.endsWith('/auth/v1/user'))).toHaveLength(1);
});

it('the production Worker uses Quran Foundation production; anything else pre-live', () => {
  expect(qfContent({ QF_ENV: 'production' })).toBe('https://apis.quran.foundation/content/api/v4');
  expect(qfOauth({ QF_ENV: 'production' })).toBe('https://oauth2.quran.foundation/oauth2/token');
  expect(qfContent({})).toBe('https://apis-prelive.quran.foundation/content/api/v4');
  expect(qfOauth({ QF_ENV: 'staging' })).toBe('https://prelive-oauth2.quran.foundation/oauth2/token');
});

it('G-15 speed: the browser keeps the CORS answer for 2 hours, so a page is one round trip, not two', async () => {
  const preflight = await handle(new Request('https://worker.example.test/v1/mushaf/3', {
    method: 'OPTIONS', headers: { Origin: 'https://staging-test.wmt-v2.pages.dev', 'Access-Control-Request-Headers': 'authorization' },
  }), { QF_CLIENT_ID: 'mock-client', QF_CLIENT_SECRET: 'mock-secret', SUPABASE_URL: 'https://db.example.test', SUPABASE_ANON_KEY: 'mock-anon' },
  { waitUntil: vi.fn() }, {} as Cache);
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get('Access-Control-Allow-Headers')).toBe('Authorization');
  expect(preflight.headers.get('Access-Control-Max-Age')).toBe('7200');
});

it('G-15d speed: a member token signed with the project key is checked in the Worker, with no call to Supabase', async () => {
  vi.resetModules();
  const { handle: fresh } = await import('./index');
  const supabase = 'https://db.example.test';
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const publicJwk = { ...await crypto.subtle.exportKey('jwk', pair.publicKey), kid: 'key-1', alg: 'ES256', use: 'sig' };
  const encode = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const sign = async (claims: Record<string, unknown>, kid = 'key-1') => {
    const body = encode({ alg: 'ES256', kid, typ: 'JWT' }) + '.' + encode(claims);
    const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new TextEncoder().encode(body)));
    return body + '.' + btoa(String.fromCharCode(...signature)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  };
  const now = Math.floor(Date.now() / 1000);
  const member = { iss: supabase + '/auth/v1', aud: 'authenticated', role: 'authenticated', sub: 'b0200000-0000-4000-8000-0000000000e1', exp: now + 3600 };
  const urls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    urls.push(url);
    if (url.endsWith('/auth/v1/.well-known/jwks.json')) return Response.json({ keys: [publicJwk] });
    if (url.endsWith('/auth/v1/user')) return new Response(null, { status: 200 });
    if (url.endsWith('/oauth2/token')) return Response.json({ access_token: 'mock-provider-token', expires_in: 3600 });
    return Response.json({ verses: [{ verse_key: '1:1', juz_number: 1, text_qpc_hafs: 'fixture', words: [{ code_v2: 'x', text_qpc_hafs: 'fixture', page_number: Number(/by_page\/(\d+)/.exec(url)?.[1]), line_number: 2, position: 1 }] }], pagination: { next_page: null } });
  }));
  const entries = new Map<string, Response>();
  const cache = {
    match: async (key: Request) => entries.get(key.url)?.clone(),
    put: async (key: Request, value: Response) => { entries.set(key.url, value); },
  } as unknown as Cache;
  const env = { QF_CLIENT_ID: 'mock-client', QF_CLIENT_SECRET: 'mock-secret', SUPABASE_URL: supabase, SUPABASE_ANON_KEY: 'mock-anon' };
  const call = (token: string) => fresh(new Request('https://worker.example.test/v1/mushaf/1', {
    headers: { Origin: 'https://wmt-v2.pages.dev', Authorization: 'Bearer ' + token },
  }), env, { waitUntil: (promise: Promise<unknown>) => void promise }, cache);

  const first = await call(await sign(member));
  expect(first.status).toBe(200);
  expect(first.headers.get('Server-Timing')).toMatch(/^auth;desc="jwt";dur=\d+, /);
  // Another member's token: checked with the key already fetched.
  expect((await call(await sign({ ...member, sub: 'b0200000-0000-4000-8000-0000000000e2' }))).status).toBe(200);
  // Turned away here, without asking Supabase: expired, another project, signed out (anon), a forged signature.
  expect((await call(await sign({ ...member, exp: now - 10 }))).status).toBe(401);
  expect((await call(await sign({ ...member, iss: 'https://other.example.test/auth/v1' }))).status).toBe(401);
  expect((await call(await sign({ ...member, role: 'anon', aud: 'anon' }))).status).toBe(401);
  const forged = (await sign(member)).split('.');
  expect((await call(forged[0] + '.' + encode({ ...member, sub: 'someone-else' }) + '.' + forged[2])).status).toBe(401);
  expect(urls.filter((url) => url.endsWith('/auth/v1/user'))).toHaveLength(0);
  expect(urls.filter((url) => url.endsWith('/jwks.json'))).toHaveLength(1);

  // A legacy (HS256) token, or a key the project doesn't publish, is checked with Supabase as before.
  const legacy = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode(member) + '.c2lnbmF0dXJl';
  const legacyAnswer = await call(legacy);
  expect(legacyAnswer.status).toBe(200);
  expect(legacyAnswer.headers.get('Server-Timing')).toMatch(/^auth;desc="supabase";dur=\d+, /);
  expect((await call(await sign(member, 'rotated-away'))).status).toBe(200);
  expect(urls.filter((url) => url.endsWith('/auth/v1/user'))).toHaveLength(2);
});

// QURAN-PAGES (#755). fixtures/pages.json holds page, line and word numbers for all 604 pages, and no Qur'an text.
describe('every ayah on the page its words are printed on, once', () => {
  type Word = { code_v2?: string; text_qpc_hafs: string; page_number: number; line_number?: number; position: number };
  type Listed = { verse_key: string; juz_number: number; text_qpc_hafs: string; words: Word[] };
  const order = pages.words.flatMap((surah, s) => surah.split(' ').map((words, a) => ({ key: (s + 1) + ':' + (a + 1), words })));
  const starts = (first: string[]) => first.map((key) => order.findIndex((ayah) => ayah.key === key));
  const pageOf = (first: number[], index: number) => first.filter((start) => start <= index).length;
  const printed = starts(pages.printed);
  const ayat: Listed[] = order.map(({ key, words }, index) => ({
    verse_key: key, juz_number: 1, text_qpc_hafs: 'fixture',
    words: words.split(',').flatMap((run) => {
      const [line, count] = run.split('x').map(Number) as [number, number];
      return Array.from({ length: count }, () => line);
    }).map((line_number, word) => ({ code_v2: 'x', text_qpc_hafs: 'fixture', page_number: pageOf(printed, index), line_number, position: word + 1 })),
  }));
  const listing = (first: number[]) => Array.from({ length: 604 }, (_, page) => ayat.slice(first[page], first[page + 1]));

  async function reader(listed: Listed[][]) {
    vi.resetModules();
    const { handle: fresh } = await import('./index');
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/auth/v1/user')) return new Response(null, { status: 200 });
      if (url.endsWith('/oauth2/token')) return Response.json({ access_token: 'mock-provider-token', expires_in: 3600 });
      const page = /by_page\/(\d+)/.exec(url)?.[1];
      return page ? Response.json({ pagination: { next_page: null }, verses: listed[Number(page) - 1] }) : new Response('{}', { status: 404 });
    }));
    const put = vi.fn(async () => {});
    const cache = { match: async () => undefined, put } as unknown as Cache;
    const env = { QF_CLIENT_ID: 'mock-client', QF_CLIENT_SECRET: 'mock-secret', SUPABASE_URL: 'https://db.example.test', SUPABASE_ANON_KEY: 'mock-anon' };
    const read = (page: number) => fresh(new Request('https://worker.example.test/v1/mushaf/' + page, {
      headers: { Origin: 'https://wmt-v2.pages.dev', Authorization: 'Bearer app-token' },
    }), env, { waitUntil: vi.fn() }, cache);
    return { read, put };
  }

  it.each([['the older print', pages.listed], ['the print its words are on', pages.printed]])('when pages are listed by %s', async (_, first) => {
    const { read } = await reader(listing(starts(first)));
    const words: string[] = [];
    const verses: string[] = [];
    for (let page = 1; page <= 604; page++) {
      const response = await read(page);
      expect(response.status, 'page ' + page).toBe(200);
      const data = await response.json() as { verses: { key: string }[]; lines: { key: string; n: number }[][] };
      verses.push(...data.verses.map((verse) => verse.key));
      words.push(...data.lines.flat().map((word) => word.key + ':' + word.n));
      const elsewhere = data.verses.filter((verse) => pageForAyah(verse.key)?.page !== page);
      expect(elsewhere, "not where the app's table says").toEqual([]);
    }
    expect(verses).toEqual(order.map((ayah) => ayah.key));
    expect(words).toEqual(ayat.flatMap((ayah) => ayah.words.map((word) => ayah.verse_key + ':' + word.position)));
    expect([verses.length, words.length]).toEqual([6236, 83665]);
  }, 60_000);

  const change = (key: string, edit: (words: Word[]) => Word[]) => listing(printed)
    .map((page) => page.map((ayah) => (ayah.verse_key === key ? { ...ayah, words: edit(ayah.words) } : ayah)));
  it.each<[string, number, Listed[][]]>([
    ['a word has no line', 562, change('67:5', (words) => words.map((word, i) => (i === 2 ? { ...word, line_number: undefined } : word)))],
    ['a word has no glyph', 562, change('67:5', (words) => words.map((word, i) => (i === 2 ? { ...word, code_v2: undefined } : word)))],
    ['a word is left out', 562, change('67:5', (words) => words.filter((_, i) => i !== 2))],
    ['an ayah has no words', 562, change('67:5', () => [])],
    ['an ayah is printed on a page that would not pick it up', 562, change('67:5', (words) => words.map((word) => ({ ...word, page_number: 563 })))],
  ])('says the page could not open, and keeps no copy, when %s', async (_, page, listed) => {
    const { read, put } = await reader(listed);
    const response = await read(page);
    expect(response.ok).toBe(false);
    expect(put).not.toHaveBeenCalled();
    expect((await read(1)).status).toBe(200);
  });
});

it('QURAN-105: a tafsir passage that starts in another surah is not served for this ayah; one that runs on into the next is', async () => {
  // Made-up words only. The range is what matters: Ibn Kathir's passage for Al-Feel is given for 104:1 to 105:1.
  const passage = { text: '<p>Made-up passage.</p>', resource_name: 'Ibn Kathir (Abridged)', verses: Object.fromEntries(['104:1', '104:2', '104:9', '105:1'].map((k) => [k, { id: 1 }])) };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/auth/v1/user')) return new Response(null, { status: 200 });
    if (url.endsWith('/oauth2/token')) return Response.json({ access_token: 'mock-provider-token', expires_in: 3600 });
    if (/\/tafsirs\/169\/by_ayah\/(104:1|105:1|105:3)$/.test(url)) return Response.json({ tafsir: passage });
    if (url.includes('/tafsirs/169/by_ayah/2:255')) return Response.json({ tafsir: { text: '<p>Made-up.</p>', resource_name: 'Ibn Kathir (Abridged)', verses: { '2:255': { id: 2 } } } });
    throw new Error('unexpected ' + url);
  }));
  const entries = new Map<string, Response>();
  const cache = { match: async (k: Request) => entries.get(k.url)?.clone(), put: async (k: Request, v: Response) => { entries.set(k.url, v); } } as unknown as Cache;
  const env = { QF_CLIENT_ID: 'mock-client', QF_CLIENT_SECRET: 'mock-secret', SUPABASE_URL: 'https://db.example.test', SUPABASE_ANON_KEY: 'mock-anon' };
  const call = (path: string) => handle(new Request('https://worker.example.test' + path, {
    headers: { Origin: 'https://app.wemovetomorrow.com', Authorization: 'Bearer app-token' },
  }), env, { waitUntil: vi.fn() }, cache);
  // Kept the day before the fix, under the old version: it isn't served any more.
  entries.set('https://worker.example.test/cache/v1/v1/ayah/105:1/tafsir/ibn-kathir', Response.json({ text: '<p>Another surah.</p>' }));
  for (const ayah of ['105:1', '105:3']) {
    const refused = await call(`/v1/ayah/${ayah}/tafsir/ibn-kathir`);
    expect([ayah, refused.status, refused.headers.get('X-Reader-Error')]).toEqual([ayah, 404, 'not_available:tafsir']);
  }
  // Al-Humazah keeps its passage, though it runs on into 105:1.
  expect(await (await call('/v1/ayah/104:1/tafsir/ibn-kathir')).json()).toMatchObject({ text: '<p>Made-up passage.</p>' });
  expect((await call('/v1/ayah/2:255/tafsir/ibn-kathir')).status).toBe(200);
});
