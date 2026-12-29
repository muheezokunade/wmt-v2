import { juzStarts, mushafAyah } from './quranFocusMetadata';
import { SURAH_NAMES } from './surahNames';

/**
 * MEMORISE-PLACES (Reviewer, #830 29 Dec 00:12 and 01:55): what someone has memorised, each ayah counted once, from the
 * portions they've placed. A set, not a sum: two entries for the same ayat count once. Entries without a place aren't
 * counted here (nothing is guessed); the old total, which adds up what was logged, stays as it is beside this one.
 * Only the app's own tables: quranFocusMetadata for surahs and ajza (no third juz list), and ayah numbers, never text.
 */
export type Placed = { first_ayah?: string | null; last_ayah?: string | null };
export type Range = [number, number];

/** "67:1" to its number in the Mushaf (1 to 6,236), or null when there's no such ayah. */
export function ayahNumber(key: string | null | undefined): number | null {
  const match = /^(\d{1,3}):(\d{1,3})$/.exec(key?.trim() ?? '');
  return match ? mushafAyah(Number(match[1]), Number(match[2]))?.ordinal ?? null : null;
}

/** The placed portions as merged ranges of ayah numbers, in order, with no overlaps. */
export function memorisedRanges(portions: Placed[]): Range[] {
  const ranges = portions
    .map((p): Range | null => {
      const first = ayahNumber(p.first_ayah);
      const last = ayahNumber(p.last_ayah);
      return first && last && first <= last ? [first, last] : null;
    })
    .filter((r): r is Range => r !== null)
    .sort((a, b) => a[0] - b[0]);
  const merged: Range[] = [];
  for (const [first, last] of ranges) {
    const top = merged[merged.length - 1];
    if (top && first <= top[1] + 1) top[1] = Math.max(top[1], last);
    else merged.push([first, last]);
  }
  return merged;
}

/** How many of the ayat from `first` to `last` (Mushaf numbers) are in the merged ranges. */
function within(ranges: Range[], first: number, last: number) {
  let n = 0;
  for (const [a, b] of ranges) n += Math.max(0, Math.min(b, last) - Math.max(a, first) + 1);
  return n;
}

export type Part = { n: number; name: string; memorised: number; total: number };

/** Every surah with at least one ayah memorised, in Mushaf order. */
export function bySurah(ranges: Range[]): Part[] {
  const out: Part[] = [];
  for (let surah = 1; surah <= 114; surah++) {
    const start = mushafAyah(surah, 1)!;
    const memorised = within(ranges, start.ordinal, start.ordinal + start.total - 1);
    if (memorised) out.push({ n: surah, name: SURAH_NAMES[surah - 1] ?? start.name, memorised, total: start.total });
  }
  return out;
}

/** The number of ayat in each juz, from its first ayah to the next juz's. */
export const juzSize = (juz: number) => (juzStarts[juz] ?? 6237) - juzStarts[juz - 1]!;

/** Every juz with at least one ayah memorised. */
export function byJuz(ranges: Range[]): Part[] {
  const out: Part[] = [];
  for (let juz = 1; juz <= 30; juz++) {
    const first = juzStarts[juz - 1]!;
    const memorised = within(ranges, first, first + juzSize(juz) - 1);
    if (memorised) out.push({ n: juz, name: `Juz ${juz}`, memorised, total: juzSize(juz) });
  }
  return out;
}

/** "Al-Mulk: all 30", "Juz 29: 30 of 431". A whole one is just that: no badge, no share, no coins. */
export const partLine = (p: Part) => `${p.name}: ${p.memorised === p.total ? `all ${p.total}` : `${p.memorised} of ${p.total}`}`;

/** The total, each ayah once. */
export const memorisedCount = (ranges: Range[]) => ranges.reduce((n, [a, b]) => n + b - a + 1, 0);
