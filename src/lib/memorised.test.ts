import { describe, expect, it } from 'vitest';
import { ayahNumber, byJuz, bySurah, juzSize, memorisedCount, memorisedRanges, partLine } from './memorised';
import { focusAyahDetails, juzStarts, mushafAyah } from './quranFocusMetadata';
import { placeName } from './memorisePlaces';

const place = (first: string | null, last: string | null) => ({ first_ayah: first, last_ayah: last });
/** Every ayah key in the Mushaf, counted out from the metadata one ayah at a time: an independent check on the sums. */
const everyAyah = Array.from({ length: 114 }, (_, i) => Array.from({ length: mushafAyah(i + 1, 1)!.total }, (_, v) => `${i + 1}:${v + 1}`)).flat();

describe('MEMORISE-PLACES: each ayah counted once, from the portions the member placed', () => {
  it('reads an ayah\'s number in the Mushaf, and nothing for one that doesn\'t exist', () => {
    expect(ayahNumber('1:1')).toBe(1);
    expect(ayahNumber('114:6')).toBe(6236);
    expect(ayahNumber('67:30')).not.toBeNull();
    expect(ayahNumber('67:31')).toBeNull();
    expect(ayahNumber('115:1')).toBeNull();
    expect(ayahNumber(null)).toBeNull();
    expect(everyAyah).toHaveLength(6236);
  });

  it('the same ayat logged twice count once, and overlapping or touching portions join up', () => {
    const ranges = memorisedRanges([place('67:1', '67:30'), place('67:1', '67:30'), place('67:10', '68:5'), place('68:6', '68:10')]);
    expect(ranges).toHaveLength(1);
    expect(memorisedCount(ranges)).toBe(30 + 10);
  });

  it('entries without a place, or with a broken one, are not counted and nothing is guessed', () => {
    expect(memorisedRanges([place(null, null), place('67:1', null), place('67:30', '67:1'), place('67:31', '67:40')])).toEqual([]);
  });

  it('by surah: a whole surah reads "all", a part reads "x of y", and a portion across surahs splits between them', () => {
    const parts = bySurah(memorisedRanges([place('67:1', '67:30'), place('78:1', '80:10')]));
    expect(parts.map(partLine)).toEqual(['Al-Mulk: all 30', 'An-Naba: all 40', "An-Nazi'at: all 46", "'Abasa: 10 of 42"]);
  });

  it('the first and last ayah of the Mushaf', () => {
    expect(bySurah(memorisedRanges([place('1:1', '1:1'), place('114:6', '114:6')])).map(partLine)).toEqual(['Al-Fatihah: 1 of 7', 'An-Nas: 1 of 6']);
    expect(byJuz(memorisedRanges([place('1:1', '1:1'), place('114:6', '114:6')])).map(partLine)).toEqual(['Juz 1: 1 of 148', 'Juz 30: 1 of 564']);
  });

  it('juz sizes: 1, and 28 to 30, match the metadata counted ayah by ayah', () => {
    const counted = new Map<number, number>();
    for (const key of everyAyah) {
      const juz = focusAyahDetails(key)!.juz;
      counted.set(juz, (counted.get(juz) ?? 0) + 1);
    }
    for (const juz of [1, 28, 29, 30]) expect(juzSize(juz), `juz ${juz}`).toBe(counted.get(juz));
    expect(juzSize(29)).toBe(431);
    expect(juzSize(30)).toBe(564);
    expect(Array.from({ length: 30 }, (_, i) => juzSize(i + 1)).reduce((a, b) => a + b, 0)).toBe(6236);
  });

  it('by juz: Al-Mulk is in juz 29, out of its 431; the whole of juz 30 reads "all 564"', () => {
    expect(byJuz(memorisedRanges([place('67:1', '67:30')])).map(partLine)).toEqual(['Juz 29: 30 of 431']);
    const juz30 = memorisedRanges([place('78:1', '114:6')]);
    expect(byJuz(juz30).map(partLine)).toEqual(['Juz 30: all 564']);
    expect(memorisedCount(juz30)).toBe(564);
  });

  it('a portion across a juz boundary splits between the two', () => {
    const last28 = juzStarts[28]! - 1; // the last ayah of juz 28 is the one before juz 29 starts
    const key = everyAyah[last28 - 1]!;
    const next = everyAyah[last28]!;
    expect(byJuz(memorisedRanges([place(key, next)])).map(partLine)).toEqual(['Juz 28: 1 of 137', 'Juz 29: 1 of 431']);
  });

  it('the whole Mushaf, placed in any order, is 6,236 once', () => {
    const ranges = memorisedRanges([place('2:1', '114:6'), place('1:1', '1:7'), place('50:1', '60:3')]);
    expect(memorisedCount(ranges)).toBe(6236);
    expect(bySurah(ranges)).toHaveLength(114);
    expect(byJuz(ranges).every((p) => p.memorised === p.total)).toBe(true);
  });
});

describe('a place in words, never "67:1"', () => {
  it('one surah, one ayah, and across surahs', () => {
    expect(placeName({ first: '67:1', last: '67:30' })).toBe('Surah Al-Mulk, verses 1 to 30');
    expect(placeName({ first: '2:255', last: '2:255' })).toBe('Surah Al-Baqarah, verse 255');
    expect(placeName({ first: '78:1', last: '80:42' })).toBe("Surah An-Naba verse 1 to Surah 'Abasa verse 42");
  });
});
