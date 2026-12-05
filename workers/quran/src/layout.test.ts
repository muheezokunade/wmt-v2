// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { manuscriptHeadings } from './layout';

it('fills the first page and a heading split over two QCF v2 pages without changing verse rows', async () => {
  const content = vi.fn(async (path: string) => path.startsWith('/chapters')
    ? { chapters: [
      { id: 1, name_arabic: 'First chapter', bismillah_pre: false },
      { id: 3, name_arabic: 'Third chapter', bismillah_pre: true },
      { id: 4, name_arabic: 'Fourth chapter', bismillah_pre: true },
    ] }
    : { verse: { words: [
      { char_type_name: 'word', text_qpc_hafs: 'Heading text' },
      { char_type_name: 'end', text_qpc_hafs: 'verse marker' },
    ] } });
  const load = content as Parameters<typeof manuscriptHeadings>[0];
  const lines = (start: number, end: number, key: string) => new Map(
    Array.from({ length: end - start + 1 }, (_, i) => [start + i, [{ key }]]),
  );
  expect(await manuscriptHeadings(load, 1, lines(2, 8, '1:1'))).toEqual([
    { before: 0, kind: 'surah', text: 'First chapter' },
  ]);
  expect(await manuscriptHeadings(load, 76, lines(1, 14, '3:200'))).toEqual([
    { before: 14, kind: 'surah', text: 'Fourth chapter' },
  ]);
  expect(await manuscriptHeadings(load, 77, lines(2, 15, '4:1'))).toEqual([
    { before: 0, kind: 'bismillah', text: 'Heading text' },
  ]);
  expect(content).toHaveBeenCalledTimes(2);
});
