import { practicePortion } from './quranMemorise';
import { ayahNumber } from './memorised';
import { SURAH_NAMES } from './surahNames';
import type { QuranWrite } from './quran';

/**
 * MEMORISE-PLACES (Reviewer, #830 29 Dec 00:12 and 01:55). Off unless the build says "true"; with it off, nothing on any
 * screen changes and nothing calls set_quran_hifdh_place (which refuses anyway until its rule date).
 */
export const placesOn = () => import.meta.env.VITE_MEMORISE_PLACES === 'true';

/** Beside the new total, so two totals never look like a mistake (Reviewer 01:55: send the sentence with the pictures). */
export const COUNTED_ONCE = 'Counted once, from the portions you’ve placed.';

export type Place = { first: string; last: string };

/** "Surah Al-Mulk, verses 1 to 30", "Surah An-Naba verse 1 to Surah 'Abasa verse 42": in words, never "67:1" (Reviewer: "verses", not "ayat"). */
export function placeName({ first, last }: Place): string {
  const [s1, a1] = first.split(':');
  const [s2, a2] = last.split(':');
  const name = (s: string | undefined) => 'Surah ' + (SURAH_NAMES[Number(s) - 1] ?? s);
  if (s1 !== s2) return `${name(s1)} verse ${a1} to ${name(s2)} verse ${a2}`;
  return a1 === a2 ? `${name(s1)}, verse ${a1}` : `${name(s1)}, verses ${a1} to ${a2}`;
}

/**
 * A place the portion's own words seem to name ("Al-Mulk 1-30", "67:1-30"), only ever offered as a question: nothing
 * is saved until the member says yes. Null when the words don't name one surah's ayat clearly.
 */
export function suggestedPlace(portion: string): Place | null {
  const range = practicePortion(portion);
  return range ? { first: `${range.surah}:${range.first}`, last: `${range.surah}:${range.last}` } : null;
}

/**
 * Saving a new portion with its place is two calls. The portion is what matters: if the place doesn't save, the portion
 * stays saved, the member isn't told the whole thing failed, and Revision asks for the place again later.
 * Returns whether the place was saved (true), there was none to save (null), or it didn't save (false).
 */
export async function saveWithPlace(save: QuranWrite, args: Record<string, unknown>, place: Place | null): Promise<boolean | null> {
  await save('log_quran_hifdh', args);
  if (!place) return null;
  try {
    await save('set_quran_hifdh_place', { p_id: args.p_id, p_first: place.first, p_last: place.last });
    return true;
  } catch {
    return false;
  }
}

const NOT_NOW = 'wmt.placeNotNow';
/** "Not now" on Revision's question hides it for that portion on this device. Nothing is stored anywhere else. */
export function notNow(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(NOT_NOW) ?? '[]') as string[]); } catch { return new Set(); }
}
export function setNotNow(id: string) {
  try { localStorage.setItem(NOT_NOW, JSON.stringify([...notNow(), id].slice(-200))); } catch { /* storage blocked: it asks again */ }
}

/** How many verses a place holds, for filling the amount when it's counted in ayat. */
export const versesIn = (p: Place) => (ayahNumber(p.last) ?? 0) - (ayahNumber(p.first) ?? 0) + 1;
