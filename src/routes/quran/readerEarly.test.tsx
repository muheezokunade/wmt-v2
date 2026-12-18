import { waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MushafPage } from '../../lib/quranReader';

// G-15d speed (#27, 17 Dec). The member's reader: page text comes from the reader Worker via readerContent.
const asked: string[] = [];
const answers = new Map<string, (value: unknown) => void>();
vi.mock('../../lib/quranReader', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/quranReader')>()),
  readerContent: vi.fn(async (path: string) => {
    asked.push(path);
    if (path === '/v1/reciters') return [{ id: 7, name: 'Reciter fixture', style: null }];
    return await new Promise((resolve) => answers.set(path, resolve));
  }),
}));

const fonts: string[] = [];
beforeEach(() => {
  asked.length = 0;
  answers.clear();
  fonts.length = 0;
  window.localStorage.clear();
  vi.stubGlobal('FontFace', class {
    constructor(_family: string, source: string) { fonts.push(/p(\d+)\.woff2/.exec(source)?.[1] ?? source); }
    load() { return Promise.resolve(this); }
  });
  Object.defineProperty(document, 'fonts', { value: { add: vi.fn(), ready: Promise.resolve() }, configurable: true });
});
afterEach(() => { vi.unstubAllGlobals(); });

const pageData = (page: number, audio = false): MushafPage => ({ page, juz: 1,
  verses: [{ key: '2:' + page, text: 'Ayah fixture ' + page, audio: audio ? 'https://verses.quran.foundation/fixture.mp3' : null }],
  lines: [[{ key: '2:' + page, glyph: '&#xFB51;', text: 'Ayah fixture ' + page }]] });
const { startReaderEarly } = await import('./readerQueries');

it('G-15d speed: the page, its recitation and its font start loading as the reader opens, before the member’s settings', async () => {
  window.localStorage.setItem('wmt-reader-hint', JSON.stringify({ page: 9, language: 'yo', reciter: 7, script: 'qpc', mode: 'mushaf' }));
  const client = new QueryClient();
  // The address names page 3; the last visit on this device was in Yoruba with reciter 7.
  expect(startReaderEarly('?page=3&from=today', client)).toBe(3);
  expect(asked).toEqual(['/v1/mushaf/3?lang=yo', '/v1/reciters', '/v1/mushaf/3?lang=yo&reciter=7']);
  expect(fonts).toEqual(['3']);
  // The reader, once its settings arrive, finds the page under the same query: no second request.
  answers.get('/v1/mushaf/3?lang=yo')!(pageData(3));
  await waitFor(() => expect(client.getQueryData(['mushaf-page', 'member', 3, 'yo', undefined])).toBeTruthy());
});

