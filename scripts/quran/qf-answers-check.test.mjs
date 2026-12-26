import { describe as group, expect, it } from 'vitest';
import { describe, itemsOf, word } from './qf-answers-check.mjs';

group('KNOW-A-SURAH answers look: no text ever printed', () => {
  it('describes items by counts, languages, types and field names only', () => {
    const items = [
      { id: 1, question: 'SECRET QUESTION TEXT', answer: 'SECRET ANSWER', language: 'en', type: 'mcq', author: 'Someone' },
      { id: 2, question: 'ANOTHER', answer: 'TEXT', language_name: 'Arabic', question_type: 'open' },
    ];
    const d = describe(items);
    expect(d).toEqual({ count: 2, languages: ['en', 'arabic'], types: ['mcq', 'open'], fields: ['answer', 'author', 'id', 'language', 'language_name', 'question', 'question_type', 'type'], named: 1 });
    expect(JSON.stringify(d)).not.toMatch(/SECRET|ANOTHER|TEXT|Someone/);
  });
  it('finds the list wherever the answer keeps it', () => {
    expect(itemsOf({ answers: [1, 2] })).toHaveLength(2);
    expect(itemsOf([1])).toHaveLength(1);
    expect(itemsOf({ nothing: true })).toEqual([]);
  });
  it('a word is short and plain', () => {
    expect(word('An answer, with words!')).toBe('ananswerwithwords');
    expect(word('x'.repeat(50))).toHaveLength(30);
  });
});
