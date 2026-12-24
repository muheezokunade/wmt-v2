import { describe, expect, it } from 'vitest';
import { memorisePath, practicePortion } from './quranMemorise';
import { SURAH_NAMES } from './surahNames';

describe('Qur’an practice ranges', () => {
  it('recognises numeric and named portions in the revision bank and circle', () => {
    expect(practicePortion('Surah Al-Fatihah 2–3')).toEqual({ surah: 1, first: 2, last: 3, firstPage: 1, lastPage: 1 });
    expect(practicePortion('2:255–257')).toEqual({ surah: 2, first: 255, last: 257, firstPage: 42, lastPage: 43 });
    expect(memorisePath('/grow/quran/memorise', practicePortion('67:10-12'), undefined, 'revision'))
      .toBe('/grow/quran/memorise?portion=67%3A10-12&from=revision');
  });

  it('a surah that runs onto the next page can be turned to its end', () => {
    expect(practicePortion('Al-Alaq 1–19')).toMatchObject({ firstPage: 597, lastPage: 598 });
  });

  it('opens every surah by its full name, also when it’s part of another one (An-Nas is in An-Nasr)', () => {
    expect(SURAH_NAMES.filter((name, i) => practicePortion(name + ' 1')?.surah !== i + 1)).toEqual([]);
  });

  it('does not guess references for freeform notes, ambiguous names or invalid bounds', () => {
    expect(practicePortion('Practise today')).toBeNull();
    expect(practicePortion('Al-Mu 3–5')).toBeNull();
    expect(practicePortion('1:6–9')).toBeNull();
    expect(practicePortion('1:6–3')).toBeNull();
  });
});
