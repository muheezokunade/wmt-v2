// KNOW-A-SURAH (Reviewer, #830 26 Dec 17:51): a read-only look at Quran Foundation's published questions and answers for
// each ayah (content API, answers/by_ayah/{key}), for surahs 103, 108 and 112, with our staging client on the pre-live
// hosts. Run by .github/workflows/qf-answers-check.yml.
// Prints ONLY counts, languages, types, field names and whether an author or source is named. Never a question's or an
// answer's text, a token, a header or an id: both are public, and the text isn't ours to pass on.
const OAUTH = 'https://prelive-oauth2.quran.foundation/oauth2/token';
const CONTENT = 'https://apis-prelive.quran.foundation/content/api/v4';
/** Surah → number of ayat. */
export const SURAHS = { 103: 3, 108: 3, 112: 4 };

/** A short fixed word (a language, a type, a field name): letters, digits, _ and - only, at most 30 characters. */
export const word = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 30) : '');

/** The list of items in an answer, wherever the API puts it. */
export function itemsOf(body) {
  if (Array.isArray(body)) return body;
  for (const key of ['answers', 'questions', 'data', 'results', 'items']) if (Array.isArray(body?.[key])) return body[key];
  return [];
}

/** What can be said about the items without their text: how many, languages, types, field names, author or source named. */
export function describe(items) {
  const pick = (item, keys) => keys.map((k) => item?.[k]).find((v) => v !== undefined && v !== null);
  const languages = new Set(), types = new Set(), fields = new Set();
  let named = 0;
  for (const item of items) {
    for (const key of Object.keys(item ?? {})) fields.add(word(key));
    const language = pick(item, ['language', 'language_name', 'lang', 'locale']);
    const type = pick(item, ['type', 'question_type', 'kind', 'format']);
    if (language !== undefined) languages.add(word(typeof language === 'object' ? language.name ?? language.iso_code : language));
    if (type !== undefined) types.add(word(type));
    if (pick(item, ['author', 'author_name', 'source', 'source_name', 'reference', 'references'])) named += 1;
  }
  return { count: items.length, languages: [...languages].filter(Boolean), types: [...types].filter(Boolean), fields: [...fields].filter(Boolean).sort(), named };
}

const errorName = (body) => word(body?.error ?? body?.type ?? body?.code ?? '');

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const { QF_CLIENT_ID: id, QF_CLIENT_SECRET: secret, QF_CONTENT_SCOPE: scope } = process.env;
  if (!id || !secret) { console.log('QF_CLIENT_ID or QF_CLIENT_SECRET is missing from the staging environment.'); process.exit(1); }
  const token = await fetch(OAUTH, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: scope || 'content.quran.read content.audio.read content.metadata.read content.translations.read content.tafsirs.read' }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!token.ok) { console.log(`token: ${token.status} ${errorName(await token.json().catch(() => ({})))}`.trim()); process.exit(1); }
  const { access_token: value } = await token.json();
  if (value) console.log(`::add-mask::${value}`);
  console.log(`token: ${token.status}`);
  let refused = 0;
  for (const [surah, ayat] of Object.entries(SURAHS)) {
    for (let ayah = 1; ayah <= ayat; ayah += 1) {
      const response = await fetch(`${CONTENT}/answers/by_ayah/${surah}:${ayah}`, { headers: { 'x-auth-token': value ?? '', 'x-client-id': id }, signal: AbortSignal.timeout(15_000) });
      if (!response.ok) { refused += 1; console.log(`${surah}:${ayah} ${response.status} ${errorName(await response.json().catch(() => ({})))}`.trim()); continue; }
      const d = describe(itemsOf(await response.json().catch(() => null)));
      // Only words and numbers: no text from any item.
      console.log(`${surah}:${ayah} ${response.status} · ${d.count} item(s) · languages: ${d.languages.join(',') || '-'} · types: ${d.types.join(',') || '-'} · author or source named on ${d.named} · fields: ${d.fields.join(',') || '-'}`);
    }
  }
  process.exit(refused === 10 ? 1 : 0);
}
