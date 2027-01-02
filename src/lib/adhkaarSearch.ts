import { entriesOf, type Dhikr } from './adhkaar';

/**
 * ADHKAAR-SEARCH (Muheez, 2 Jan 2027): a few letters find an everyday du'a by its title, how it's said, its meaning or its Arabic.
 * Nothing typed leaves the phone. Spelling is forgiving, as these words are written many ways: "sayyidul istighfaar" finds Sayyid al-Istighfar.
 */
export const plain = (text: string) => text.normalize('NFD').replace(/\p{M}|[\u0640'’‘`ʼʿʾ]/gu, '').toLowerCase()
  .replace(/ٱ/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/([a-z])\1+/g, '$1').trim();

/** Words members use, and the collection's word for the same thing. Only for finding: nobody is shown these. */
const SAME = [
  ['dua', 'duas', 'supplication'], ['wake', 'waking', 'woke'], ['leave', 'leaving', 'exit'], ['rain', 'raining'], ['wudu', 'wudhu', 'ablution'], ['masjid', 'mosque'], ['toilet', 'bathroom'], ['home', 'house'],
  ['car', 'vehicle', 'bus'], ['iftar', 'fast', 'fasting'], ['shaytan', 'shaitan', 'satan'], ['food', 'eating', 'meal'], ['sick', 'health'],
  ['journey', 'travel', 'traveling', 'traveler', 'traveller'], ['forgiveness', 'istighfar'], ['tawhid', 'tawheed', 'oneness'], ['bed', 'sleeping'], ['dress', 'clothes'], ['azan', 'adhan'],
].map((words) => words.map(plain));
const meant = (word: string) => [...new Set([word, ...(word.length > 4 && word.endsWith('ul') ? [word.slice(0, -2)] : []),
  ...SAME.filter((words) => words.some((w) => w === word || (word.length > 2 && w.startsWith(word)))).flat()])];

/** Typed in between: "dua for travel" and "prayer for rain" are about travel and rain. By themselves they're looked for like any word. */
const SMALL = new Set(['a', 'an', 'the', 'for', 'of', 'to', 'in', 'on', 'my', 'when', 'before', 'after', 'dua', 'duas', 'supplication', 'prayer'].map(plain));
/** Every word typed has to be there; what has them all in its title comes first. The start of a word is enough. */
export function findDuas(typed: string, live?: boolean): Dhikr[] {
  const every = plain(typed).split(' ').filter(Boolean);
  const big = every.filter((word) => !SMALL.has(word));
  const words = big.length ? big : every;
  if (!words.length) return [];
  const has = (text: string) => { const inside = ` ${plain(text)}`; return words.every((word) => meant(word).some((w) => inside.includes(` ${w}`))); };
  const all = entriesOf('everyday', live);
  const named = all.filter((entry) => has(entry.title));
  return [...named, ...all.filter((entry) => !named.includes(entry) && has([entry.title, entry.latin, entry.meaning, entry.arabic].join(' ')))];
}
