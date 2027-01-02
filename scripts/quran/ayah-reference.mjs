// FOCUS-NIGHT: prints private.quran_ayahs' three arrays from the structural metadata the app already ships
// (src/lib/quranFocusMetadata.ts, Tanzil, CC BY; src/lib/quranIndex.ts), so nobody types them. The migration holds the
// output; src/lib/quranAyahReference.test.ts checks that both still agree.
//   node scripts/quran/ayah-reference.mjs
import { readFileSync } from 'node:fs';

export function arrays(root = new URL('../../', import.meta.url)) {
  const meta = readFileSync(new URL('src/lib/quranFocusMetadata.ts', root), 'utf8');
  const index = readFileSync(new URL('src/lib/quranIndex.ts', root), 'utf8');
  const chapters = [...meta.slice(meta.indexOf('const chapters'), meta.indexOf('] as const')).matchAll(/\["[^"]*", (\d+), (\d+)\]/g)].map((m) => [Number(m[1]), Number(m[2])]);
  const list = (source, name) => source.slice(source.indexOf(name)).split('[')[1].split(']')[0].split(',').map((n) => Number(n.trim())).filter(Boolean);
  return { surahStarts: chapters.map((c) => c[0] + 1), surahLengths: chapters.map((c) => c[1]), pageFirst: list(index, 'const pageFirstAyat'), juzFirst: list(meta, 'export const juzStarts') };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = arrays();
  const sql = (xs) => `array[${xs.join(',')}]`;
  console.log(`-- ${a.surahStarts.length} surahs, ${a.pageFirst.length} pages, ${a.juzFirst.length} juz`);
  console.log(`surah_first int[] := ${sql(a.surahStarts)};`);
  console.log(`page_first int[] := ${sql(a.pageFirst)};`);
  console.log(`juz_first int[] := ${sql(a.juzFirst)};`);
}
