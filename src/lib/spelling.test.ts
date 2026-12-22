// One spelling (Muheez, 22 Dec, #27): "Allaah" everywhere in the app's own words. A published translation keeps its
// translator's wording, so the Qur'an 13:11 quotation (Sahih International) and the reader's sample text are left alone.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
const QUOTED = 'Indeed, Allah will not change the condition of a people';
const OLD = /\bAllah\b/;

it('SPELLING: the app says "Allaah"', () => {
  const ours = [...files('src').filter((f) => /\.tsx?$/.test(f) && !/\.test\.|\/routes\/dev\//.test(f)), ...files('public/howto').filter((f) => f.endsWith('.vtt'))];
  expect(ours.length).toBeGreaterThan(200);
  const wrong = ours.flatMap((f) => readFileSync(f, 'utf8').split('\n').flatMap((line, i) => (OLD.test(line.replace(QUOTED, '')) ? [`${f}:${i + 1}`] : [])));
  expect(wrong).toEqual([]);
});
