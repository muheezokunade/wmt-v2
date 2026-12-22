import { describe, expect, it } from 'vitest';
import { juzPages, pageForAyah, readerPage, searchSurahs } from './quranIndex';

describe('Mushaf index', () => {
  it('locates ayat at surah and page boundaries', () => {
    expect(pageForAyah('1:7')).toEqual({ ayah: '1:7', page: 1 });
    expect(pageForAyah('2:1')).toEqual({ ayah: '2:1', page: 2 });
    expect(pageForAyah('2:255')).toEqual({ ayah: '2:255', page: 42 });
    expect(pageForAyah('114:6')).toEqual({ ayah: '114:6', page: 604 });
    expect(pageForAyah('2:287')).toBeNull();
    expect(pageForAyah('115:1')).toBeNull();
    expect(pageForAyah('2:0')).toBeNull();
  });

  it('goes by the page an ayah is printed on, where the older print breaks elsewhere (22 Dec)', () => {
    const pages = (keys: string[]) => keys.map((key) => pageForAyah(key)?.page);
    expect(pages(['5:77', '5:78', '6:130', '6:131', '55:18', '55:19'])).toEqual([120, 121, 144, 145, 531, 532]);
    expect(pages(['87:10', '87:11', '96:12', '96:13', '96:19', '97:1', '100:6'])).toEqual([591, 592, 597, 598, 598, 598, 600]);
  });

  it('accepts exactly the printed page range', () => {
    expect(readerPage('1')).toBe(1);
    expect(readerPage('604')).toBe(604);
    expect(readerPage('605')).toBeNull();
    expect(readerPage('1e2')).toBeNull();
    expect(juzPages).toHaveLength(30);
    expect(juzPages[29]).toBe(582);
  });

  it('finds surahs by number, name, or plain spelling', () => {
    expect(searchSurahs('1').map(({ surah }) => surah)).toEqual([1]);
    expect(searchSurahs('Fatihah').some(({ surah }) => surah === 1)).toBe(true);
    expect(searchSurahs('999')).toEqual([]);
  });
});
