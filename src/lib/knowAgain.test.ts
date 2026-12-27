import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { knownSurah } from './knowASurah';
import { questionKey, todaysReturns } from './knowAgain';

it('KNOW-AGAIN: a question’s key is the first 16 hex of the sha256 of its words', async () => {
  const q = knownSurah(103)!.questions[0]!.question;
  expect(await questionKey(q)).toBe(createHash('sha256').update(q).digest('hex').slice(0, 16));
  expect(await questionKey(q)).toMatch(/^[0-9a-f]{16}$/);
});

it('KNOW-AGAIN: today’s questions are the oldest the file still has, no more than allowed; unknown keys never take a place', async () => {
  const asr = knownSurah(103)!, kawthar = knownSurah(108)!;
  const k = (s: number, i: number) => questionKey((s === 103 ? asr : kawthar).questions[i]!.question);
  const old = Array.from({ length: 5 }, (_, i) => ({ surah: 103, question: String(i).repeat(16) }));
  const due = [...old, { surah: 108, question: await k(108, 2) }, { surah: 103, question: await k(103, 0) }, { surah: 103, question: await k(103, 1) }];
  const two = await todaysReturns({ allowed: 2, due });
  expect(two.map((x) => `${x.entry.surah} ${x.q.question}`)).toEqual([`108 ${kawthar.questions[2]!.question}`, `103 ${asr.questions[0]!.question}`]);
  expect(await todaysReturns({ allowed: 0, due })).toEqual([]);
  expect((await todaysReturns({ allowed: 5, due: old })).length).toBe(0);
});
