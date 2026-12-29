import { getAyahWords } from './words';
import { encChapterTranslations, englishTranslation, englishTranslationIds, getTafsir, getTranslation, NotAvailable } from './ayah';
import { manuscriptHeadings, surahStarts } from './layout';
import { isSpaceOrigin } from '../../shared/spaceHost';
import { verifyMemberToken } from './jwt';

type Env = {
  /** "true" only once Spaces have their own addresses (MT-08): also allow https://<space>.wemovetomorrow.com. */
  ALLOW_SPACE_ORIGINS?: string;
  QF_CLIENT_ID: string;
  QF_CLIENT_SECRET: string;
  QF_CONTENT_SCOPE?: string;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  /** "production" on the production Worker (Quran Foundation's production API); pre-live otherwise. */
  QF_ENV?: string;
};

type PageWord = { code_v2: string; text_qpc_hafs?: string; line_number: number; page_number: number; position?: number };
type VerseTranslation = { resource_id?: number; text: string };
type Verse = {
  verse_key: string;
  juz_number: number;
  text_qpc_hafs: string;
  text_indopak_nastaleeq?: string;
  translations?: VerseTranslation[];
  words?: PageWord[];
  audio?: { url: string; segments?: unknown };
};
type Context = { waitUntil(promise: Promise<unknown>): void };

// Go-live (#27, 12 Dec): the production Worker uses Quran Foundation's production API, with its own
// production client; staging stays on pre-live.
export const qfContent = (env: Pick<Env, 'QF_ENV'>) =>
  env.QF_ENV === 'production' ? 'https://apis.quran.foundation/content/api/v4' : 'https://apis-prelive.quran.foundation/content/api/v4';
export const qfOauth = (env: Pick<Env, 'QF_ENV'>) =>
  env.QF_ENV === 'production' ? 'https://oauth2.quran.foundation/oauth2/token' : 'https://prelive-oauth2.quran.foundation/oauth2/token';
const audioHosts = new Set(['verses.quran.foundation', 'verses.quran.com', 'audio.qurancdn.com', 'download.quranicaudio.com', 'quranicaudio.com']);
let token: { value: string; expires: number } | undefined;

// Which upstream step failed, and its HTTP status. Never carries a token, a secret or a member's data.
export class UpstreamError extends Error {
  constructor(readonly stage: 'oauth' | 'content' | 'quranenc', readonly status: number, readonly detail = '') {
    super(stage + ':' + status + (detail ? ':' + detail : ''));
  }
}
let pendingToken: Promise<string> | undefined;

async function fetchToken(env: Env) {
  // Tafsir needs its own scope: without it Quran Foundation answers 403 insufficient_scope.
  const scope = env.QF_CONTENT_SCOPE || 'content.quran.read content.audio.read content.metadata.read content.translations.read content.tafsirs.read';
  const request = (requestedScope: string) => fetch(qfOauth(env), {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + btoa(env.QF_CLIENT_ID + ':' + env.QF_CLIENT_SECRET),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: requestedScope }),
    signal: AbortSignal.timeout(8000),
  });
  let response = await request(scope);
  if (!env.QF_CONTENT_SCOPE && response.status === 400) {
    const body = await response.clone().json().catch(() => ({})) as { error?: string };
    if (body.error === 'invalid_scope') response = await request('content');
  }
  if (!response.ok) {
    // OAuth error codes are fixed words (invalid_client, invalid_scope...), safe to log.
    const body = await response.json().catch(() => ({})) as { error?: unknown };
    throw new UpstreamError('oauth', response.status, typeof body.error === 'string' ? body.error.replace(/[^a-z_]/g, '').slice(0, 40) : '');
  }
  const data = await response.json() as { access_token?: string; expires_in?: number };
  if (!data.access_token || !Number.isFinite(data.expires_in)) throw new UpstreamError('oauth', response.status, 'no_token');
  token = { value: data.access_token, expires: Date.now() + Math.max(0, data.expires_in! - 30) * 1000 };
  return token.value;
}

function accessToken(env: Env) {
  if (token && token.expires > Date.now()) return Promise.resolve(token.value);
  pendingToken ??= fetchToken(env).finally(() => { pendingToken = undefined; });
  return pendingToken;
}

// Queue item 5 (#27, 12 Dec): keep the token warm. In its last 5 minutes a request starts the next
// token in the background (one at a time), so no reader waits for OAuth at the hour mark.
export function warmToken(env: Env, context: Context, now = Date.now()) {
  if (!token || pendingToken || token.expires - now > 5 * 60_000) return;
  pendingToken = fetchToken(env).catch(() => token?.value ?? '').finally(() => { pendingToken = undefined; });
  context.waitUntil(pendingToken);
}

async function quranContent<T>(env: Env, path: string): Promise<T> {
  const get = (value: string) => fetch(qfContent(env) + path, {
    headers: { 'x-auth-token': value, 'x-client-id': env.QF_CLIENT_ID },
    signal: AbortSignal.timeout(8000),
  });
  const value = await accessToken(env);
  let response = await get(value);
  if (response.status === 401) {
    if (token?.value === value) token = undefined;
    response = await get(await accessToken(env));
  }
  if (!response.ok) throw new UpstreamError('content', response.status);
  return response.json() as Promise<T>;
}

// Word timings for a verse's recitation: [word position, start ms, end ms], numbers only.
function audioSegments(value: unknown): [number, number, number][] | null {
  if (!Array.isArray(value)) return null;
  const out: [number, number, number][] = [];
  for (const item of value) {
    if (!Array.isArray(item) || item.length < 3) continue;
    const [n, start, end] = item.slice(-3) as unknown[];
    if ([n, start, end].every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0) && (end as number) > (start as number)) {
      out.push([n as number, start as number, end as number]);
    }
  }
  return out.length ? out : null;
}

function audioUrl(value: string | undefined) {
  if (!value) return null;
  const url = new URL(value, 'https://verses.quran.foundation/');
  return url.protocol === 'https:' && audioHosts.has(url.hostname) ? url.href : null;
}

type PageLanguage = 'en' | 'yo' | 'ha' | 'ar';

/**
 * A safeguard. Quran.com's public service lists its pages by an older print than the one whose lines and fonts it gives
 * us (QCF v2): on 25 pages, up to 7 ayat printed there are listed under the page beside it. (page: the page to read them
 * from, over all 604 pages, 22 Dec 2026.) On 22 Dec the live app's page 597 already listed what's printed on it, so the
 * signed-in service may not do this. Each ayah goes by its own words, so it's right either way and never shows twice.
 */
const LISTED_BESIDE: Record<number, number> = {
  120: 121, 121: 122, 122: 123, 145: 144, 531: 532, 532: 533, 533: 534, 564: 565, 567: 568,
  569: 570, 575: 576, 583: 584, 586: 585, 588: 587, 589: 588, 590: 589, 592: 591, 593: 592,
  594: 593, 595: 594, 596: 595, 597: 596, 598: 597, 599: 598, 600: 599,
};

async function listedVerses(env: Env, page: number, params: URLSearchParams): Promise<Verse[]> {
  const verses: Verse[] = [];
  for (let batch = 1; batch <= 5; batch++) {
    const query = new URLSearchParams(params);
    query.set('page', String(batch));
    const data = await quranContent<{ verses: Verse[]; pagination: { next_page: number | null } }>(
      env, '/verses/by_page/' + page + '?' + query,
    );
    verses.push(...data.verses);
    if (data.pagination.next_page === null) return verses;
  }
  throw new Error('incomplete_page');
}

const inOrder = (a: Verse, b: Verse) => {
  const [surah = 0, ayah = 0] = a.verse_key.split(':').map(Number);
  const [otherSurah = 0, otherAyah = 0] = b.verse_key.split(':').map(Number);
  return surah - otherSurah || ayah - otherAyah;
};

async function pageContent(env: Env, page: number, reciter: number | null, language: PageLanguage = 'en') {
  const params = new URLSearchParams({
    mushaf: '1', fields: 'text_qpc_hafs,text_indopak_nastaleeq',
    words: 'true', word_fields: 'code_v2,text_qpc_hafs,page_number,line_number,position', translations: englishTranslationIds, per_page: '50',
  });
  if (reciter !== null) params.set('audio', String(reciter));
  const beside = LISTED_BESIDE[page];
  const [listed, borrowed] = await Promise.all([listedVerses(env, page, params), beside ? listedVerses(env, beside, params) : []]);
  const found = new Map<string, Verse>();
  for (const [verse, from] of [...listed.map((v) => [v, page] as const), ...borrowed.map((v) => [v, beside] as const)]) {
    // Every word of an ayah is on one page, on a line, in order. If one can't be placed, the page isn't complete.
    const on = verse.words?.[0]?.page_number;
    if (!on || verse.words!.some((word, index) => word.page_number !== on || !word.line_number || !word.code_v2
      || (word.position ?? index + 1) !== index + 1)) throw new Error('incomplete_page');
    if (on === page) found.set(verse.verse_key, verse);
    // Listed here but printed on a page that doesn't read this one: it would show nowhere.
    else if (from === page && LISTED_BESIDE[on] !== page) throw new Error('incomplete_page');
  }
  const verses = [...found.values()].sort(inOrder);
  if (!verses.length || verses.some((verse) => !verse.text_qpc_hafs)) throw new Error('incomplete_page');
  const lines = new Map<number, { glyph: string; key: string; text?: string; n?: number }[]>();
  for (const verse of verses) {
    for (const word of verse.words ?? []) {
      const line = lines.get(word.line_number!) ?? []; // checked above
      line.push({ glyph: word.code_v2!, key: verse.verse_key, text: word.text_qpc_hafs, ...(word.position ? { n: word.position } : {}) });
      lines.set(word.line_number!, line);
    }
  }
  const get = <T,>(path: string) => quranContent<T>(env, path);
  const [headings, surahs] = await Promise.all([
    manuscriptHeadings(get, page, lines).catch(() => []),
    surahStarts(get, verses.map((verse) => verse.verse_key)).catch(() => []),
  ]);
  // G-16: verse mode shows the member's language; Yoruba and Hausa come from QuranEnc.
  const enc = language === 'yo' || language === 'ha'
    ? await encChapterTranslations([...new Set(verses.map((verse) => verse.verse_key.split(':')[0]!))], language).catch(() => null)
    : null;
  const translationOf = (verse: Verse) => language === 'ar' ? null
    : language === 'en' ? englishTranslation(verse.translations)?.text ?? null
    : enc?.get(verse.verse_key)?.text ?? null;
  return {
    page, juz: verses[0]!.juz_number,
    ...(headings.length ? { headings } : {}),
    ...(surahs.length ? { surahs } : {}),
    lines: [...lines].sort(([a], [b]) => a - b).map(([, words]) => words),
    verses: verses.map((verse) => ({
      key: verse.verse_key, text: verse.text_qpc_hafs, indoPak: verse.text_indopak_nastaleeq ?? null,
      translation: translationOf(verse), audio: audioUrl(verse.audio?.url),
      segments: audioUrl(verse.audio?.url) ? audioSegments(verse.audio?.segments) : null,
    })),
  };
}

async function reciters(env: Env) {
  const data = await quranContent<{ recitations: Array<{ id: number; reciter_name: string; style: string | null }> }>(
    env, '/resources/recitations?language=en',
  );
  return data.recitations.map(({ id, reciter_name, style }) => ({ id, name: reciter_name, style }));
}

// A member's sign-in, once checked with Supabase, is trusted for 60 s on this Worker instance, so
// turning pages doesn't wait on Supabase every time. Only a SHA-256 of the header is kept, never
// the token itself.
const signedIn = new Map<string, number>();
const SIGNED_IN_MS = 60_000;

type SignIn = { allowed: boolean; how: 'none' | 'cached' | 'jwt' | 'supabase' };

async function canRead(request: Request, env: Env): Promise<SignIn> {
  const authorization = request.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) return { allowed: false, how: 'none' };
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(authorization));
  const key = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const until = signedIn.get(key);
  if (until && until > Date.now()) return { allowed: true, how: 'cached' };
  const remember = () => {
    if (signedIn.size >= 500) signedIn.delete(signedIn.keys().next().value as string);
    signedIn.set(key, Date.now() + SIGNED_IN_MS);
  };
  // G-15d: a token signed with the project's published key is checked here, with no round trip
  // (0.5 to 0.75 s on staging for the first request in a minute). Otherwise, ask Supabase as before.
  const local = await verifyMemberToken(authorization.slice('Bearer '.length), env.SUPABASE_URL);
  if (local !== null) {
    if (local) remember(); else signedIn.delete(key);
    return { allowed: local, how: 'jwt' };
  }
  const response = await fetch(env.SUPABASE_URL + '/auth/v1/user', {
    headers: { Authorization: authorization, apikey: env.SUPABASE_ANON_KEY },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    signedIn.delete(key);
    return { allowed: false, how: 'supabase' };
  }
  remember();
  return { allowed: true, how: 'supabase' };
}

// The app's previews and staging (Pages), and the production domains, so the switch to
// app.wemovetomorrow.com doesn't break the reader (reviewer, #99 follow-up 3).
export function allowedOrigin(origin: string, spaces = false) {
  return /^https:\/\/(?:[a-z0-9-]+\.)?wmt-v2\.pages\.dev$/.test(origin)
    || /^https:\/\/(?:app\.|www\.)?wemovetomorrow\.com$/.test(origin)
    || (spaces && isSpaceOrigin(origin));
}

export async function handle(request: Request, env: Env, context: Context, cache: Cache) {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  if (!origin || !allowedOrigin(origin, env.ALLOW_SPACE_ORIGINS === 'true')) {
    return new Response(null, { status: 403 });
  }
  const headers = new Headers({
    'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Authorization',
    'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Expose-Headers': 'X-Reader-Error, Server-Timing',
    'Timing-Allow-Origin': origin, Vary: 'Origin', 'Cache-Control': 'private, no-store',
    // G-15 speed (#27, 15 Dec): every reader request carries the member's token, so the browser asks
    // first (OPTIONS): each new page took an extra round trip (0.15 s on slow 4G). Browsers keep this
    // answer up to 2 hours (Chromium's cap), so a page turn is one round trip.
    'Access-Control-Max-Age': '7200',
  });
  // Queue item 5: where the time goes, readable in the browser's network panel and in CI.
  const started = Date.now();
  const timing: string[] = [];
  const mark = (name: string, since: number, desc?: string) =>
    timing.push(name + (desc ? ';desc="' + desc + '"' : '') + ';dur=' + (Date.now() - since));
  const withTiming = () => { mark('total', started); headers.set('Server-Timing', timing.join(', ')); return headers; };
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'GET') return new Response(null, { status: 405, headers });

  const pageMatch = /^\/v1\/mushaf\/([1-9]\d{0,2})$/.exec(url.pathname);
  const page = Number(pageMatch?.[1]);
  const isReciters = url.pathname === '/v1/reciters';
  // G-16: one ayah's translation (the member's language) or tafsir (Ibn Kathir or as-Sa'di).
  const ayahMatch = /^\/v1\/ayah\/([1-9]\d{0,2}:[1-9]\d{0,2})\/(translation\/(en|yo|ha)|tafsir\/(ibn-kathir|sadi)|words\/(en|yo|ha))$/.exec(url.pathname);
  const ayah = ayahMatch?.[1];
  if (ayah && (Number(ayah.split(':')[0]) > 114 || Number(ayah.split(':')[1]) > 286)) return new Response(null, { status: 404, headers });
  if (!isReciters && !ayahMatch && (!pageMatch || page > 604)) return new Response(null, { status: 404, headers });
  const language = url.searchParams.get('lang') ?? 'en';
  if (!['en', 'yo', 'ha', 'ar'].includes(language)) return new Response(null, { status: 400, headers });
  const reciter = url.searchParams.get('reciter');
  if (reciter !== null && !/^[1-9]\d{0,2}$/.test(reciter)) return new Response(null, { status: 400, headers });

  let upstreamStarted = 0;
  try {
    const authStarted = Date.now();
    const { allowed, how } = await canRead(request, env);
    mark('auth', authStarted, how);
    if (!allowed) return new Response(null, { status: 401, headers: withTiming() });
    warmToken(env, context);
    // Only public display fields enter the cache. Member tokens and CORS headers stay out of it.
    const query = isReciters || ayahMatch ? '' : '?lang=' + language + (reciter ? '&reciter=' + reciter : '');
    // QURAN-105: tafsir has its own version, so a passage kept before a fix isn't served for the rest of its day. The rest
    // keep theirs. Going back to the version before this one goes back to /cache/v1 too.
    const kept = ayahMatch?.[4] ? '/cache/v2' : '/cache/v1';
    const key = new Request(url.origin + kept + url.pathname + query);
    const cacheStarted = Date.now();
    const cached = await cache.match(key);
    mark('cache', cacheStarted, cached ? 'hit' : 'miss');
    headers.set('Content-Type', 'application/json; charset=utf-8');
    if (cached) return new Response(cached.body, { headers: withTiming() });

    upstreamStarted = Date.now();
    const content = <T,>(path: string) => quranContent<T>(env, path);
    const result = isReciters ? await reciters(env)
      : ayahMatch?.[3] ? await getTranslation(content, ayah!, ayahMatch[3] as 'en' | 'yo' | 'ha')
      : ayahMatch?.[4] ? await getTafsir(content, ayah!, ayahMatch[4] as 'ibn-kathir' | 'sadi')
      : ayahMatch?.[5] ? await getAyahWords(content, ayah!, ayahMatch[5] as 'en' | 'yo' | 'ha')
      : await pageContent(env, page, reciter === null ? null : Number(reciter), language as PageLanguage);
    mark('qf', upstreamStarted);
    const body = JSON.stringify(result);
    // QF Developer Terms: content may not be cached longer than 1 week. We keep it 1 day.
    context.waitUntil(cache.put(key, new Response(body, { headers: { 'Cache-Control': 'public, max-age=86400' } })));
    return new Response(body, { headers: withTiming() });
  } catch (error) {
    // Errors say where the time went too (pre-live's missing pages took 0.5-2 s with no breakdown).
    if (upstreamStarted) mark('qf', upstreamStarted);
    if (pageMatch && error instanceof UpstreamError && error.stage === 'content' && error.status === 404) {
      headers.set('X-Reader-Error', 'not_available:page');
      return new Response(null, { status: 404, headers: withTiming() });
    }
    if (error instanceof NotAvailable) {
      headers.set('X-Reader-Error', 'not_available:' + error.message);
      return new Response(null, { status: 404, headers: withTiming() });
    }
    // The reviewer and Workers Logs can see which step failed (e.g. "oauth:401:invalid_client") without a secret.
    const reason = error instanceof UpstreamError ? error.message
      : error instanceof Error && error.name === 'TimeoutError' ? 'timeout'
      : error instanceof Error && /^[a-z_]{1,40}$/.test(error.message) ? error.message : 'error';
    console.error(JSON.stringify({ event: 'reader_upstream_failed', path: url.pathname, reason }));
    headers.set('X-Reader-Error', reason);
    return new Response(null, { status: 503, headers: withTiming() });
  }
}

export default {
  fetch(request: Request, env: Env, context: Context) {
    return handle(request, env, context, (caches as CacheStorage & { default: Cache }).default);
  },
};
