// QURAN-105 (Reviewer, 28 Dec): asks production's own source (Quran Foundation, production client) and passes each answer
// through the reader's own getTafsir. A tafsir passage is given for a run of ayat, so one that starts in another surah must
// include this surah's first ayah: asking for the first ayah of all 114, and all of Al-Feel, finds every one. Prints ayah
// numbers and counts only: never the text, a token or a header. Production's source is right (29 Dec: Al-Feel's passage covers
// 105:1 to 105:5; only the public API mixes it up), so it fails if any ayah is held back.
// Run by Go live, step "quran-check". It changes nothing.
import { getTafsir, NotAvailable } from '../../workers/quran/src/ayah.ts';

const chapterCount = 114;

const OAUTH = 'https://oauth2.quran.foundation/oauth2/token';
const CONTENT = 'https://apis.quran.foundation/content/api/v4';
const FEEL = ['105:1', '105:2', '105:3', '105:4', '105:5'];

/** For each ayah: 'served', 'held back' (starts in another surah) or 'none' (the source has no passage for it). */
export async function check(getContent, choice, ayat, atOnce = 6) {
  const out = new Map();
  const left = [...ayat];
  await Promise.all(Array.from({ length: atOnce }, async () => {
    for (let ayah = left.shift(); ayah; ayah = left.shift()) {
      let missing = false;
      const content = async (path) => {
        const answer = await getContent(path);
        if (answer === null) { missing = true; throw new Error('none'); }
        return answer;
      };
      try { await getTafsir(content, ayah, choice); out.set(ayah, 'served'); }
      catch (error) {
        if (missing) out.set(ayah, 'none');
        else if (error instanceof NotAvailable) out.set(ayah, 'held back');
        else throw error;
      }
    }
  }));
  return out;
}

export const heldBack = (answers) => [...answers].filter(([, a]) => a === 'held back').map(([ayah]) => ayah)
  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

/**
 * What the source sends for one ayah, in facts only (never the text): the fields, the ayat it says the passage covers, its
 * length, whether it's the same text as Al-Humazah's (104:1), and how often it names the elephant and the slanderer.
 */
export function facts(ayah, tafsir, humazah) {
  const text = String(tafsir?.verses?.[ayah]?.text || tafsir?.text || '');
  const covers = Object.keys(tafsir?.verses ?? {});
  const times = (word) => (text.match(new RegExp(word, 'gi')) ?? []).length;
  return `${ayah}: fields ${Object.keys(tafsir ?? {}).sort().join(',') || 'none'} · covers ${covers.length ? `${covers[0]} to ${covers.at(-1)} (${covers.length})` : 'not said'}`
    + ` · length ${text.length} · same as 104:1: ${humazah === undefined ? '-' : text === humazah ? 'yes' : 'no'}`
    + ` · elephant ${times('elephant')} · slander ${times('slander')}`;
}

async function main() {
  const { QF_CLIENT_ID: id, QF_CLIENT_SECRET: secret, QF_CONTENT_SCOPE: scope } = process.env;
  if (!id || !secret) { console.log('::error::Quran Foundation’s production client is missing.'); process.exit(1); }
  const token = await fetch(OAUTH, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: scope || 'content.quran.read content.audio.read content.metadata.read content.translations.read content.tafsirs.read' }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!token.ok) { console.log(`::error::token: ${token.status}`); process.exit(1); }
  const { access_token: value } = await token.json();
  console.log(`::add-mask::${value}`);
  const getContent = async (path) => {
    for (let tries = 0; ; tries++) {
      const response = await fetch(CONTENT + path, { headers: { 'x-auth-token': value, 'x-client-id': id }, signal: AbortSignal.timeout(15_000) });
      if (response.ok) return response.json();
      if (response.status === 404) return null;
      if (tries === 3) throw new Error(`content: ${response.status}`);
      await new Promise((done) => setTimeout(done, 1000 * (tries + 1)));
    }
  };
  const ayat = [...new Set([...Array.from({ length: chapterCount }, (_, i) => `${i + 1}:1`), ...FEEL])];
  // First what the source sends, so that an answer we didn't expect can be understood.
  let humazah;
  for (const ayah of ['104:1', '104:9', ...FEEL, '106:1']) {
    const tafsir = (await getContent(`/tafsirs/169/by_ayah/${ayah}`))?.tafsir;
    console.log(`Ibn Kathir ${facts(ayah, tafsir, humazah)}`);
    if (ayah === '104:1') humazah = String(tafsir?.verses?.[ayah]?.text || tafsir?.text || '');
  }
  let right = true;
  for (const [choice, name] of [['ibn-kathir', 'Ibn Kathir'], ['sadi', 'as-Sa’di']]) {
    const answers = await check(getContent, choice, ayat);
    const held = heldBack(answers);
    const count = (what) => [...answers.values()].filter((a) => a === what).length;
    console.log(`${name}: ${answers.size} ayat asked · ${count('served')} served · held back: ${held.join(' ') || 'none'} · no passage: ${count('none')}`);
    if (held.length) right = false;
  }
  if (!right) { console.log('::error::The source gives these ayat a passage that starts in another surah. The reader hides it if it has QURAN-105 (startsInAnotherSurah).'); process.exit(1); }
  console.log('As expected: every passage starts in its own surah.');
}
if (process.argv[1] && import.meta.url.endsWith('/' + process.argv[1].split('/').pop())) await main();
