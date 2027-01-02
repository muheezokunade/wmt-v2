import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error: a plain script, with no types.
import { arrays } from '../../scripts/quran/ayah-reference.mjs';
import { pageForAyah } from './quranIndex';

// FOCUS-NIGHT: private.quran_ayahs is made from the metadata the app ships, never typed. This keeps the migration's
// arrays and the app's metadata the same.
describe('the ayah reference in 20270222997596', () => {
  const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20270222997596_focus_night.sql'), 'utf8');
  const inSql = (name: string) => sql.split(`${name} int[] := array[`)[1]!.split(']')[0]!.split(',').map(Number);
  const a = arrays(pathToFileURL(join(process.cwd(), '/'))) as { surahStarts: number[]; surahLengths: number[]; pageFirst: number[]; juzFirst: number[] };
  it('holds the app\'s own surah, page and juz starts', () => {
    expect(inSql('surah_first')).toEqual(a.surahStarts);
    expect(inSql('page_first')).toEqual(a.pageFirst);
    expect(inSql('juz_first')).toEqual(a.juzFirst);
    expect(a.surahStarts).toHaveLength(114);
    expect(a.pageFirst).toHaveLength(604);
    expect(a.surahStarts[113]! + a.surahLengths[113]! - 1).toBe(6236);
  });
  it('puts an ayah on the page the reader does', () => {
    const at = (surah: number, ayah: number) => { const n = a.surahStarts[surah - 1]! + ayah - 1; return a.pageFirst.filter((p) => p <= n).length; };
    for (const [surah, ayah] of [[1, 1], [2, 286], [18, 1], [18, 110], [32, 1], [67, 30], [114, 6]] as const) {
      expect(at(surah, ayah), `${surah}:${ayah}`).toBe(pageForAyah(`${surah}:${ayah}`)!.page);
    }
  });
});
