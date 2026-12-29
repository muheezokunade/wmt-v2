import { expect, it } from 'vitest';
import { check, facts, heldBack } from './tafsir-live-check.mjs';

it('QURAN-105: the live check holds back only a passage that starts in another surah, and says when there is none', async () => {
  // Made-up words only.
  const passage = (...keys) => ({ tafsir: { text: 'Made-up.', verses: Object.fromEntries(keys.map((k) => [k, {}])) } });
  const source = { '104:1': passage('104:1', '104:9', '105:1'), '105:1': passage('104:1', '104:9', '105:1'), '105:2': passage('104:1', '105:1'), '2:1': passage('2:1'), '6:1': null };
  const answers = await check(async (path) => source[path.split('/').pop()], 'ibn-kathir', Object.keys(source));
  expect(Object.fromEntries(answers)).toEqual({ '104:1': 'served', '105:1': 'held back', '105:2': 'held back', '2:1': 'served', '6:1': 'none' });
  expect(heldBack(answers)).toEqual(['105:1', '105:2']);
  await expect(check(async () => { throw new Error('content: 500'); }, 'ibn-kathir', ['1:1'])).rejects.toThrow('content: 500');
});

it('QURAN-105: the facts say what a passage covers and whether it is Al-Humazah\u2019s, never its text', () => {
  const made = 'Made-up words about an Elephant.';
  expect(facts('105:1', { text: made, verses: { '104:1': {}, '105:1': {} } }, made))
    .toBe('105:1: fields text,verses \u00b7 covers 104:1 to 105:1 (2) \u00b7 length 32 \u00b7 same as 104:1: yes \u00b7 elephant 1 \u00b7 slander 0');
  expect(facts('105:1', { text: made }, 'Other.')).toContain('covers not said \u00b7 length 32 \u00b7 same as 104:1: no');
  expect(facts('105:1', undefined, 'Other.')).toContain('fields none');
  expect(facts('105:1', { text: made }, 'Other.')).not.toContain('Made-up');
});
