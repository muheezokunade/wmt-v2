import type { MushafVerse } from './quranReader';
import { surahName } from './surahNames';

/** TEST YOURSELF (docs/engineering/hifdh-test-plan.md): the source's words of an ayah, as Memorise splits them. */
export const wordsOf = (verse: MushafVerse) => verse.text.trim().split(/\s+/);

/** A word she forgot: the source's ayah and the word's place in it. The word's text is always read from the source. */
export type WatchWord = { verse_key: string; word_position: number };
export type Result = { key: string; had: boolean };

/**
 * The cue for an ayah: its first third, never cut mid-word. A short ayah (one to three words) has no useful third, so the end
 * of the ayah before it is the cue and the whole short ayah is hidden; with no ayah before it in the portion, the surah's name.
 */
export function cueFor(verses: MushafVerse[], index: number): { shown: number; before?: string[]; surah?: string } {
  const words = wordsOf(verses[index]!);
  if (words.length > 3) return { shown: Math.max(1, Math.round(words.length / 3)) };
  const previous = verses[index - 1];
  if (previous && surahName(previous.key) === surahName(verses[index]!.key)) {
    const before = wordsOf(previous);
    return { shown: 0, before: before.slice(before.length - Math.max(1, Math.round(before.length / 3))) };
  }
  return { shown: 0, surah: surahName(verses[index]!.key) };
}

