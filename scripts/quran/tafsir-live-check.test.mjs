import { expect, it } from 'vitest';
import { check, heldBack } from './tafsir-live-check.mjs';

it('QURAN-105: the live check holds back only a passage that starts in another surah, and says when there is none', async () => {
  // Made-up words only.
  const passage = (...keys) => ({ tafsir: { text: 'Made-up.', verses: Object.fromEntries(keys.map((k) => [k, {}])) } });
  const source = { '104:1': passage('104:1', '104:9', '105:1'), '105:1': passage('104:1', '104:9', '105:1'), '105:2': passage('104:1', '105:1'), '2:1': passage('2:1'), '6:1': null };
  const answers = await check(async (path) => source[path.split('/').pop()], 'ibn-kathir', Object.keys(source));
  expect(Object.fromEntries(answers)).toEqual({ '104:1': 'served', '105:1': 'held back', '105:2': 'held back', '2:1': 'served', '6:1': 'none' });
  expect(heldBack(answers)).toEqual(['105:1', '105:2']);
  await expect(check(async () => { throw new Error('content: 500'); }, 'ibn-kathir', ['1:1'])).rejects.toThrow('content: 500');
});
