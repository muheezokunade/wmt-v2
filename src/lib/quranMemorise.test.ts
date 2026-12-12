import { describe, expect, it } from 'vitest';
import { memorisePath, practicePortion } from './quranMemorise';

describe('Qur’an practice ranges', () => {
  it('recognises numeric and named portions in the revision bank and circle', () => {
    expect(practicePortion('Surah Al-Fatihah 2–3')).toEqual({ surah: 1, first: 2, last: 3, firstPage: 1, lastPage: 1 });
    expect(practicePortion('2:255–257')).toEqual({ surah: 2, first: 255, last: 257, firstPage: 42, lastPage: 43 });
    expect(memorisePath('/grow/quran/memorise', practicePortion('67:10-12'), undefined, 'revision'))
      .toBe('/grow/quran/memorise?portion=67%3A10-12&from=revision');
  });

  it('does not guess references for freeform notes, ambiguous names or invalid bounds', () => {
    expect(practicePortion('Practise today')).toBeNull();
    expect(practicePortion('Al-Mu 3–5')).toBeNull();
    expect(practicePortion('1:6–9')).toBeNull();
    expect(practicePortion('1:6–3')).toBeNull();
  });
});
