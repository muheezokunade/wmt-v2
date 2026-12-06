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
