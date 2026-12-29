// QURAN-105 (Reviewer, #830 26 Dec): does our own source (Quran Foundation, staging's client, pre-live hosts) give Ibn Kathir
// (169) for 105:1 a passage whose range starts in Al-Humazah? Prints only each answer's status, range (first and last ayah
// key), how many ayat it covers and its length in characters. Never the text, a token or a header.
// Run by .github/workflows/qf-tafsir-range-check.yml.
const OAUTH = 'https://prelive-oauth2.quran.foundation/oauth2/token';
const CONTENT = 'https://apis-prelive.quran.foundation/content/api/v4';
const AYAT = ['104:1', '104:9', '105:1', '105:5', '106:1'];

/** The range a passage is given for, from its own list of ayat: first and last key, and how many. */
export function rangeOf(verses) {
  const keys = Object.keys(verses ?? {}).filter((k) => /^\d+:\d+$/.test(k))
    .sort((a, b) => { const [x, y] = a.split(':').map(Number); const [p, q] = b.split(':').map(Number); return x - p || y - q; });
  return keys.length ? { from: keys[0], to: keys[keys.length - 1], count: keys.length } : null;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const { QF_CLIENT_ID: id, QF_CLIENT_SECRET: secret, QF_CONTENT_SCOPE: scope } = process.env;
  if (!id || !secret) { console.log('QF_CLIENT_ID or QF_CLIENT_SECRET is missing from the staging environment.'); process.exit(1); }
  const token = await fetch(OAUTH, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: scope || 'content.quran.read content.audio.read content.metadata.read content.translations.read content.tafsirs.read' }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!token.ok) { console.log(`token: ${token.status}`); process.exit(1); }
  const { access_token: value } = await token.json();
  if (value) console.log(`::add-mask::${value}`);
  for (const ayah of AYAT) {
    const response = await fetch(`${CONTENT}/tafsirs/169/by_ayah/${ayah}`, { headers: { 'x-auth-token': value ?? '', 'x-client-id': id }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) { console.log(`${ayah}: ${response.status}`); continue; }
    const { tafsir } = await response.json().catch(() => ({}));
    const range = rangeOf(tafsir?.verses);
    const length = typeof tafsir?.text === 'string' ? tafsir.text.length : 0;
    console.log(`${ayah}: ${response.status} · range ${range ? `${range.from} to ${range.to} (${range.count} ayat)` : 'not given'} · ${length} characters`);
  }
}
