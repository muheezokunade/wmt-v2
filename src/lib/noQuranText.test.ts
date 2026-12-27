// @vitest-environment node
// QURAN-TEXT-OUT (Reviewer, #830 27 Dec 15:00): no ayah text in the repository's files; the app reads it from the Qur'an Worker.
// Ayah text comes fully vowelled (and the Mushaf's glyph codes are in the presentation forms), while the stand-ins are plain
// unvowelled words. So this fails on any vowel mark, Qur'anic mark or presentation form outside the few files kept below, each
// with its reason. Translations can't be told apart this way: they were checked by hand (the PR lists them).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const KEPT: Record<string, string> = {
  'src/routes/quran/ReaderOpening.tsx': 'the isti\'adha, which isn\'t an ayah (Reviewer, 15:00)',
  'src/routes/quran/readerOpening.test.tsx': 'the same isti\'adha, checked on the opening screen',
  'src/lib/shareCard.ts': 'alhamdulillah on the khatm card, a phrase of thanks people say every day (Reviewer, 15:00)',
  'e2e/helpers/quran-letters.ts': 'single letters and marks, one at a time, to check the font draws each one',
};
// The ayah-end ornaments and ﷺ are signs, not text.
const ALLOWED = new Set(['\u06DD', '\uFD3E', '\uFD3F', '\uFDFA']);
const MARKS = /[\u064B-\u0652\u0670\u06D6-\u06ED\uFB50-\uFDFF\uFE70-\uFEFC]/gu;
const SKIP = /(^|\/)(node_modules|dist|\.git|playwright-report|test-results)(\/|$)|\.(png|jpe?g|webp|woff2?|pdf|ico|ttf|otf|mp[34]|zip|lock)$/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (SKIP.test(path)) return [];
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

it('QURAN-TEXT-OUT: no vowelled Arabic or Mushaf glyph codes outside the kept files', () => {
  const found = ['src', 'e2e', 'scripts', 'supabase', 'workers', 'docs', 'public'].flatMap(files)
    .filter((path) => !KEPT[path])
    .flatMap((path) => {
      const marks = (readFileSync(path, 'utf8').match(MARKS) ?? []).filter((c) => !ALLOWED.has(c));
      return marks.length ? [`${path}: ${marks.length}`] : [];
    });
  expect(found).toEqual([]);
});

it('QURAN-TEXT-OUT: each kept file still needs keeping', () => {
  for (const path of Object.keys(KEPT)) expect(readFileSync(path, 'utf8').match(MARKS)?.length, path).toBeGreaterThan(0);
});
