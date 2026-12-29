// QURAN-105 (Reviewer, 28 Dec): asks production's own source (Quran Foundation, production client) and passes each answer
// through the reader's own getTafsir. A tafsir passage is given for a run of ayat, so one that starts in another surah must
// include this surah's first ayah: asking for the first ayah of all 114, and all of Al-Feel, finds every one. Prints ayah
// numbers and counts only: never the text, a token or a header. Fails unless exactly Al-Feel (Ibn Kathir) is held back.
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
  let right = true;
  for (const [choice, name, expected] of [['ibn-kathir', 'Ibn Kathir', FEEL], ['sadi', 'as-Sa’di', []]]) {
    const answers = await check(getContent, choice, ayat);
    const held = heldBack(answers);
    const count = (what) => [...answers.values()].filter((a) => a === what).length;
    console.log(`${name}: ${answers.size} ayat asked · ${count('served')} served · held back: ${held.join(' ') || 'none'} · no passage: ${count('none')}`);
    if (held.join() !== expected.join()) right = false;
  }
  if (!right) { console.log('::error::Not what was expected: only Al-Feel in Ibn Kathir should be held back.'); process.exit(1); }
  console.log('As expected: only Al-Feel in Ibn Kathir is held back.');
}
if (process.argv[1] && import.meta.url.endsWith('/' + process.argv[1].split('/').pop())) await main();
