#!/usr/bin/env node
// ADHKAAR: copies the texts of Grow › Adhkaar from https://github.com/fitrahive/dua-dhikr (MIT), at one named commit.
// Nobody types or rewords a text here: this script writes src/lib/adhkaarTexts.json, and only this script.
//
//   node scripts/adhkaar/copy.mjs                     write the texts again (an entry keeps `checked` only if its words are the same)
//   node scripts/adhkaar/copy.mjs --compare           change nothing; fail if the file differs from the collection
//   node scripts/adhkaar/copy.mjs --sheet out.html    write the checking sheet, for a person of knowledge
//   … --from <folder>                                 read a clone of the collection instead of GitHub
//
// * What the collection says about rewards (`fawaid`, `benefits`) is never read.
// * An entry that is Qur'an from start to end has no text here, only which ayat it is: the app shows those from our own
//   Qur'an source (src/lib/adhkaarAyat.ts).
// * QUOTED entries have an ayah inside a hadith. The hadith's own words are kept, with a marker where the ayah stands
//   ({43:13:12-20/20} is words 12 to 20 of the 20 in that ayah); the app fills it from the same source, Arabic and meaning.
// * Every ayah taken out is compared with quran.com's text, marks set aside, and the script stops if one word differs.
//   That text is read, compared and thrown away: this adds no Qur'an to the repo.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const COLLECTION = 'https://github.com/fitrahive/dua-dhikr';
export const COMMIT = '326251f2cf995587304bc55facd8322028d209e4';
/** The checking sheet's number, on its first page: one more each time it's handed out again. */
const SHEET = 2;
export const FILE = fileURLToPath(new URL('../../src/lib/adhkaarTexts.json', import.meta.url));

const range = (surah, last) => Array.from({ length: last }, (_, i) => `${surah}:${i + 1}`);
const KURSI = ['2:255'];
const IKHLAAS = range(112, 4);
const FALAQ = range(113, 5);
const NAAS = range(114, 6);

export const SETS = [
  { id: 'morning', from: 'morning-dhikr', ayat: { 1: KURSI, 2: IKHLAAS, 3: FALAQ, 4: NAAS } },
  { id: 'evening', from: 'evening-dhikr', ayat: { 1: KURSI, 2: IKHLAAS, 3: FALAQ, 4: NAAS } },
  { id: 'salah', from: 'dhikr-after-salah', ayat: { 9: KURSI, 10: IKHLAAS, 11: FALAQ, 12: NAAS } },
  { id: 'everyday', from: 'daily-dua', ayat: { 36: ['23:97', '23:98'], 38: ['14:41'] },
    // Which clauses of the transliteration and which sentences of the meaning are the ayah's.
    quoted: {
      17: { ayat: ['43:13', '43:14'], latin: [4, 4], meaning: [2, 3] },
      22: { ayat: ['43:13', '43:14'], latin: [5, 6], meaning: [3, 4] },
      29: { ayat: ['2:156'], latin: [1, 1], meaning: [1, 1] },
    } },
];

const clean = (text) => (text ?? '').trim();
/** "Recite 3x" → 3. Nothing said → once. */
export const timesOf = (note) => Number(/^(?:Recite|Read) (\d+)x/.exec(clean(note))?.[1] ?? 1);
/** The note, when it says more than how many times. */
export const noteOf = (note) => (/^(?:Recite|Read) \d+x$/.test(clean(note)) ? '' : clean(note));

const WORD = /[\p{L}\p{M}\u0640]+/gu;
/** The letters of an Arabic word, with every mark set aside and each alif, ya and ta written one way. */
export const letters = (word) => word.normalize('NFKD').replace(/[\p{M}\u0640\u06e5\u06e6]/gu, '').replace(/[\u0671\u0622\u0623\u0625]/gu, '\u0627').replace(/\u0649/gu, '\u064a').replace(/\u0629/gu, '\u0647').replace(/\u06cc/gu, '\u064a');
const words = (text) => [...text.matchAll(WORD)].map((m) => ({ said: letters(m[0]), from: m.index, to: m.index + m[0].length })).filter((w) => w.said);

/**
 * Where these ayat stand in a text. The run may begin inside the first ayah ("and say: …"), never end inside the last.
 * Returns its place and, for each ayah, first-last/total. Throws if the text's words aren't exactly the ayat's.
 */
export function findAyat(arabic, ayat, quran) {
  const here = words(arabic);
  const all = ayat.flatMap((key) => quran[key].map((spellings, i, list) => ({ spellings, key, n: i + 1, of: list.length })));
  const first = all.filter((w) => w.key === ayat[0]).length;
  const found = [];
  for (let skip = 0; skip < first && !found.length; skip += 1) {
    const run = all.slice(skip);
    if (run.length < 4) break;
    for (let at = 0; at + run.length <= here.length; at += 1) if (run.every((w, i) => w.spellings.includes(here[at + i].said))) found.push({ skip, at, run });
  }
  if (found.length !== 1) throw new Error(`${ayat.join(' ')}: found ${found.length} times in the text, not once`);
  const [{ skip, at, run }] = found;
  return {
    from: here[at].from, to: here[at + run.length - 1].to, alone: run.length === here.length, whole: skip === 0,
    marker: `{${ayat.map((key) => { const mine = run.filter((w) => w.key === key); return `${key}:${mine[0].n}-${mine.at(-1).n}/${mine[0].of}`; }).join(' ')}}`,
  };
}

/** The clauses from a to b (counted from 1) replaced by a marker, their last stop kept. */
export function takeOut(text, [a, b], ends) {
  const parts = text.match(new RegExp(`[^${ends}]+[${ends}]*\\s*`, 'gu'));
  if (parts.join('') !== text || parts.length < b) throw new Error('clauses not found');
  const last = parts[b - 1];
  return parts.slice(0, a - 1).join('') + '{ayah}' + last.slice(last.search(new RegExp(`[${ends}]`, 'u'))) + parts.slice(b).join('');
}

export function entriesOf(set, rows, quran) {
  return rows.map((row, i) => {
    const n = i + 1;
    const [arabic, latin, meaning] = [clean(row.arabic), clean(row.latin), clean(row.translation)];
    const entry = { id: `${set.id}-${n}`, title: clean(row.title), times: timesOf(row.notes), note: noteOf(row.notes), source: clean(row.source), checked: false };
    const quoted = set.quoted?.[n];
    const ayat = set.ayat[n] ?? quoted?.ayat;
    if (!ayat) return { ...entry, arabic, latin, meaning };
    const place = findAyat(arabic, ayat, quran);
    if (!quoted) {
      if (!place.alone) throw new Error(`${entry.id}: has words of its own around the ayah`);
      // Said from the middle of the ayah ("My Lord, I seek refuge…"): only those words are shown.
      return { ...entry, ayat, ...(place.whole ? {} : { arabic: place.marker, latin: '', meaning: '{ayah}' }) };
    }
    return {
      ...entry, ayat, arabic: arabic.slice(0, place.from) + place.marker + arabic.slice(place.to),
      latin: takeOut(latin, quoted.latin, '.,'), meaning: takeOut(meaning, quoted.meaning, '.'),
    };
  });
}

/** Over everything but `checked`, so a text changed by hand is noticed (src/lib/adhkaar.test.ts). */
export const digest = (sets) => createHash('sha256').update(JSON.stringify(sets.map((set) => ({
  ...set, entries: set.entries.map((entry) => ({ ...entry, checked: false })),
})))).digest('hex');

/** Each ayah's words as quran.com has them, only to compare with: the Mushaf's spelling, which the app shows, and the everyday one. */
async function ayatToCompare() {
  const keys = [...new Set(SETS.flatMap((set) => [...Object.values(set.ayat).flat(), ...Object.values(set.quoted ?? {}).flatMap((q) => q.ayat)]))];
  const quran = {};
  for (const key of keys) {
    const answer = await fetch(`https://api.quran.com/api/v4/verses/by_key/${key}?fields=text_imlaei,text_qpc_hafs`);
    if (!answer.ok) throw new Error(`${key}: ${answer.status}`);
    const { verse } = await answer.json();
    // Amiri Quran's own letters and marks, and the three that src/lib/quranFont.ts (forAmiri) turns into ones it has.
    const strange = verse.text_qpc_hafs.match(/[^\s\u0621-\u063a\u0640-\u0658\u065e\u0660-\u0669\u0670\u0671\u06cc\u06d6-\u06ed]/u);
    if (strange) throw new Error(`${key}: the app's font has no shape for U+${strange[0].codePointAt(0).toString(16)}`);
    const mushaf = words(verse.text_qpc_hafs);
    const everyday = words(verse.text_imlaei);
    if (!mushaf.length || mushaf.length !== everyday.length) throw new Error(`${key}: the two spellings don't have the same number of words`);
    quran[key] = mushaf.map((w, i) => [w.said, everyday[i].said]);
  }
  return quran;
}

async function collection(folder) {
  const read = async (path) => {
    if (folder) return readFileSync(resolve(folder, path), 'utf8');
    const answer = await fetch(`https://raw.githubusercontent.com/fitrahive/dua-dhikr/${COMMIT}/${path}`);
    if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
    return answer.text();
  };
  const quran = await ayatToCompare();
  const sets = [];
  for (const set of SETS) sets.push({ id: set.id, entries: entriesOf(set, JSON.parse(await read(`data/dua-dhikr/${set.from}/en.json`)), quran) });
  return { sets, licence: clean(await read('LICENSE')) };
}

const html = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const SET_NAMES = { morning: 'Morning adhkaar', evening: 'Evening adhkaar', salah: 'After Salah', everyday: 'Everyday du’as' };
const number = (entry) => entry.id.split('-')[1];
const named = (entry) => `${SET_NAMES[entry.id.split('-')[0]]} ${number(entry)}`;
const ayatNamed = (keys) => `${keys[0]}${keys.length > 1 ? `–${keys.at(-1).split(':')[1]}` : ''}`;
const isAyat = (entry) => entry.ayat && (!entry.arabic || entry.arabic.startsWith('{') && entry.arabic.endsWith('}'));

/** The words two texts have in the same order (a longest common run of words), to see whether they're one du'a. */
function shared(a, b) {
  const rows = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) rows[i][j] = a[i] === b[j] ? rows[i + 1][j + 1] + 1 : Math.max(rows[i + 1][j], rows[i][j + 1]);
  const [inA, inB] = [new Set(), new Set()];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { inA.add(i); inB.add(j); i += 1; j += 1; } else if (rows[i + 1][j] >= rows[i][j + 1]) i += 1; else j += 1;
  }
  return { inA, inB, share: (2 * rows[0][0]) / (a.length + b.length) };
}

/** Du'as in more than one set whose Arabic, meaning or number of times isn't the same: each pair once. */
export function versions(sets) {
  const own = sets.flatMap((set) => set.entries).filter((entry) => entry.arabic && !isAyat(entry));
  const pairs = [];
  own.forEach((a, i) => own.slice(i + 1).forEach((b) => {
    if (a.id.split('-')[0] === b.id.split('-')[0]) return;
    const [mine, theirs] = [a, b].map((entry) => words(entry.arabic).map((w) => w.said));
    if (Math.min(mine.length, theirs.length) < 5 || shared(mine, theirs).share < 0.7) return;
    const differs = ['arabic', 'latin', 'meaning', 'times', 'note', 'source'].filter((field) => a[field] !== b[field]);
    if (differs.length) pairs.push({ a, b, differs });
  }));
  return pairs;
}

/** One word written more than one way across the sets, each with the words before it, exactly as copied: [{ said, in }]. */
export function spellings(sets, word, before = 3) {
  const found = new Map();
  for (const entry of sets.flatMap((set) => set.entries).filter((e) => e.arabic && !isAyat(e))) {
    const all = words(entry.arabic);
    all.forEach((w, i) => {
      if (w.said !== letters(word)) return;
      const written = entry.arabic.slice(w.from, w.to);
      const at = found.get(written) ?? { said: entry.arabic.slice(all[Math.max(0, i - before)].from, w.to), in: [] };
      if (!at.in.includes(entry)) at.in.push(entry);
      found.set(written, at);
    });
  }
  return [...found.values()];
}

// Names the collection may write in more than one way, in its sources, notes and titles.
const NAMES = [/\b(?:al-)?Bukh?ari\b/g, /\b(?:at-)?Tirmi[dz]h?[iz]i?\b/g, /\bAbu Da(?:w|)ud\b/g, /\b(?:an-)?Nasa['’]?i\b/g, /\bS(?:ah|hah)ih\b/g, /\bIbnu?\b/g, /\bAyat(?:ul| al-) ?Kursi\b/g];
/** Each of those names that is spelled more than one way: [[spelling, entries], …]. */
export function nameSpellings(sets) {
  return NAMES.map((name) => {
    const found = new Map();
    for (const entry of sets.flatMap((set) => set.entries)) {
      for (const written of new Set([entry.title, entry.source, entry.note].join(' | ').match(name) ?? [])) found.set(written, [...(found.get(written) ?? []), entry]);
    }
    return [...found].sort((a, b) => b[1].length - a[1].length);
  }).filter((ways) => ways.length > 1);
}

/** One side of a pair, with the words the other hasn't got marked. */
function marked(text, other, letter = (word) => word) {
  const cut = (value) => value.split(/(\s+)/u);
  const [mine, theirs] = [cut(text), cut(other)];
  const [a, b] = [mine, theirs].map((parts) => parts.filter((_, i) => i % 2 === 0).map(letter));
  const { inA } = shared(a, b);
  return mine.map((part, i) => (i % 2 || inA.has(i / 2) || !part ? html(part) : `<mark>${html(part)}</mark>`)).join('');
}

const FIELDS = { arabic: 'the Arabic', latin: 'how it’s said', meaning: 'the meaning', times: 'how many times', note: 'how many times', source: 'the source' };

export function sheet({ sets, licence }) {
  const pairs = versions(sets);
  const alike = (entry) => pairs.filter(({ a, b }) => a.id === entry.id || b.id === entry.id).map(({ a, b }) => named(a.id === entry.id ? b : a));
  const arabic = (text) => html(text).replace(/\{([^}]+)\}/g, (_, mark) => `<span class="gap" dir="ltr">Qur’an ${mark.split(' ').map((part) => part.replace(/:(\d+)-(\d+)\/(\d+)$/, (_m, from, to, of) => (from === '1' && to === of ? '' : `, words ${from} to ${to}`))).join(' and ')}</span>`);
  const text = (e) => (isAyat(e)
    ? `<p class="q">${e.arabic ? `Part of the Qur’an: ${arabic(e.arabic)}.` : `Qur’an ${ayatNamed(e.ayat)}.`} The app takes it from the Qur’an itself, so only the source and the number of times need checking.</p>`
    : `<p class="ar" lang="ar" dir="rtl">${arabic(e.arabic)}</p><p class="la">${html(e.latin.replace('{ayah}', '(the ayah)'))}</p><p>${html(e.meaning.replace(/\{ayah\}\.?/, `(the meaning of Qur’an ${ayatNamed(e.ayat ?? [''])}, from the Qur’an’s own translation)`))}</p>`);
  const row = (e) => `<tr><td class="n">${number(e)}</td><td><b>${html(e.title)}</b>${text(e)}
<p class="s">${e.source ? html(e.source) : '<b>The collection gives no source.</b>'}</p>${alike(e).length ? `<p class="s v">Also in ${alike(e).join(' and ')}, not the same: see “Side by side”.</p>` : ''}</td>
<td class="t">${e.times}×${e.note ? `<p class="s">The collection says: “${html(e.note)}”</p>` : ''}</td><td class="b"><span></span></td><td></td></tr>`;
  const side = (one, other) => `<td class="half"><b>${named(one)}: ${html(one.title)}</b><p class="ar" lang="ar" dir="rtl">${marked(one.arabic, other.arabic)}</p><p class="la">${marked(one.latin, other.latin)}</p><p>${marked(one.meaning, other.meaning)}</p><p class="s">${one.times}×${one.note ? ` (“${html(one.note)}”)` : ''} · ${marked(one.source || 'No source', other.source || 'No source')}</p></td>`;
  const questions = [
    'The app opens the morning adhkaar from 03:00 to 15:00, and the evening adhkaar after that. Are those the right hours? If not, what should start and end each one?',
    'A new day starts at 03:00 in the app, so evening adhkaar finished after midnight still count for that evening. Is that right?',
    'Morning 15 and Evening 15: the collection says once, 10 times or 100 times. The app counts once and shows the collection’s note. What should it be?',
    'After Salah 13 is only for after Fajr. The app shows it after every Salah, with that note. Should it show only after Fajr?',
    'After Salah 5, 6 and 7 have no source in the collection. Which source should be written there?',
    'The ayat are shown in Arabic with their meaning, but not how to say them in English letters. Is that right?',
    'The last word below is written in more than one way in the collection. Which is right where, or is each right in its place?',
    'These names are spelled in more than one way in the collection. Which spelling should the app use for each?',
  ];
  const ways = spellings(sets, 'قدير').map((way) => `<p class="ar" lang="ar" dir="rtl">${html(way.said)}</p><p class="s">In ${way.in.map(named).join(', ')}.</p>`).join('');
  const names = nameSpellings(sets).map((ways) => `<p>${ways.map(([written, where]) => `<b>${html(written)}</b> (${where.length > 3 ? `${where.length} entries` : where.map(named).join(', ')})`).join(' or ')}</p>`).join('');
  const under = { [questions.length - 2]: ways, [questions.length - 1]: names };
  const box = '<td class="b"><span></span></td><td></td>';
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Adhkaar: checking sheet, version ${SHEET}</title><style>
@page { size: A4; margin: 11mm; }
body { font: 12px/1.4 system-ui, sans-serif; color: #111; background: #fff; margin: 0; } h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 17px; margin: 22px 0 6px; break-after: avoid; }
table { width: 100%; border-collapse: collapse; } th, td { border: 1px solid #999; padding: 7px 9px; text-align: left; vertical-align: top; } th { background: #eee; } thead { display: table-header-group; } tr { break-inside: avoid; } h2 + table > tbody > tr:first-child { break-before: avoid; }
p { margin: 4px 0; } .ar { font: 20px/1.75 "Amiri", "Amiri Quran", serif; } .la { color: #444; font-style: italic; } .s, .q { color: #555; font-size: 12px; } .v { color: #111; } .gap { font: 12px system-ui, sans-serif; background: #eee; padding: 2px 6px; border-radius: 4px; }
mark { background: #ffe58a; } .n { width: 24px; } .t { width: 78px; } .b { width: 44px; } .b span { display: block; width: 22px; height: 22px; border: 2px solid #111; margin: auto; } .w { width: 22%; } .half { width: 50%; }
pre { white-space: pre-wrap; font: 10px/1.4 system-ui, sans-serif; color: #555; break-inside: avoid; }
</style><h1>Adhkaar: checking sheet, version ${SHEET}</h1>
<p><b>This takes the place of the one before it.</b> New here: questions 7 and 8. The texts are the same.</p>
<p>For each one, please check the Arabic, how it’s said, the meaning, the source, and how many times. Tick “Right”, or write what should change. Members see an entry only after it’s ticked here.</p>
<p class="s">The texts are copied, unchanged, from ${COLLECTION}, commit ${COMMIT.slice(0, 12)}. In the sources, “HR.” means “narrated by” and “QS.” means a surah of the Qur’an. The app leaves out “HR.” and “No.”.</p>
<h2>Questions first</h2><table><thead><tr><th>No.</th><th>Question</th><th>Right</th><th class="w">Answer</th></tr></thead><tbody>${questions.map((q, i) => `<tr><td class="n">${i + 1}</td><td>${html(q)}${under[i] ?? ''}</td>${box}</tr>`).join('\n')}</tbody></table>
${sets.map((set) => `<h2>${SET_NAMES[set.id]} (${set.entries.length})</h2><table><thead><tr><th>No.</th><th>Arabic, how to say it, meaning, source</th><th>Times</th><th>Right</th><th class="w">What should change</th></tr></thead><tbody>${set.entries.map(row).join('\n')}</tbody></table>`).join('\n')}
<h2>Side by side: in two sets, but not the same (${pairs.length})</h2><p class="s">What only one of the two has is marked. Morning and evening words may differ on purpose (“asbahnaa”, “amsaynaa”).</p>
<table><tbody>${pairs.map(({ a, b, differs }) => `<tr><td colspan="2" class="s">Not the same: ${[...new Set(differs.map((field) => FIELDS[field]))].join(', ')}.</td></tr><tr>${side(a, b)}${side(b, a)}</tr>`).join('\n')}</tbody></table>
<h2>The collection’s licence</h2><pre>${html(licence)}</pre></html>\n`;
}

async function main(argv) {
  const after = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
  const { sets, licence } = await collection(after('--from'));
  if (argv.includes('--sheet')) return writeFileSync(resolve(after('--sheet')), sheet({ sets }));
  const now = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : { sets: [] };
  if (argv.includes('--compare')) {
    if (digest(now.sets) !== digest(sets)) throw new Error('src/lib/adhkaarTexts.json is not what the collection says at that commit.');
    return console.log(`Same as the collection: ${sets.map((s) => `${s.id} ${s.entries.length}`).join(', ')}`);
  }
  const old = new Map(now.sets.flatMap((set) => set.entries).map((entry) => [entry.id, entry]));
  for (const entry of sets.flatMap((set) => set.entries)) {
    const was = old.get(entry.id);
    if (was?.checked && JSON.stringify({ ...was, checked: false }) === JSON.stringify(entry)) entry.checked = true;
  }
  writeFileSync(FILE, JSON.stringify({ collection: COLLECTION, commit: COMMIT, licence, digest: digest(sets), sets }, null, 1) + '\n');
  console.log(sets.map((s) => `${s.id} ${s.entries.length}`).join(', '));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
