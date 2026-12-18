import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MushafPage, ReaderProgress } from '../../lib/quranReader';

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
const { MushafReader } = await import('./Reader');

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
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const data: ReaderProgress = {
  progress: { today: '2026-12-17', page: 3, start_page: 3, today_pages: 0, month_pages: 0, monthly_goal: 60,
    focus: '', unit: 'ayat', target: 30, memorised: 0, streak: 0 },
  preferences: { mode: 'mushaf', script: 'qpc', arabic_size: 2, translation_size: 2, show_translation: true, reciter: 7 },
  action: null, actions: [],
};
const pageData = (page: number, audio = false): MushafPage => ({ page, juz: 1,
  verses: [{ key: '2:' + page, text: 'Ayah fixture ' + page, audio: audio ? 'https://verses.quran.foundation/fixture.mp3' : null }],
  lines: [[{ key: '2:' + page, glyph: '&#xFB51;', text: 'Ayah fixture ' + page }]] });
const reader = (client: QueryClient) => render(<QueryClientProvider client={client}>
  <MemoryRouter><MushafReader data={data} backTo="/today" onSave={vi.fn()} onSettings={vi.fn()} onLink={vi.fn()} onReload={vi.fn()} /></MemoryRouter>
</QueryClientProvider>);

it('G-15d speed: the reader remembers what it showed, and a page whose recitation is loaded isn’t fetched again for its text', async () => {
  const client = new QueryClient();
  client.setQueryData(['mushaf-page', 'member', 3, 'en', 7], pageData(3, true));
  client.setQueryData(['quran-recitation-list'], [{ id: 7, name: 'Reciter fixture', style: null }]);
  reader(client);
  expect(await screen.findByRole('region', { name: 'Mushaf page 3' })).toBeTruthy();
  expect(asked).not.toContain('/v1/mushaf/3?lang=en');
  // The next page comes ahead of the turn, its recitation with it.
  await waitFor(() => expect(asked).toEqual(expect.arrayContaining(['/v1/mushaf/4?lang=en', '/v1/mushaf/4?lang=en&reciter=7'])));
  expect(JSON.parse(window.localStorage.getItem('wmt-reader-hint')!)).toEqual(
    { page: 3, language: 'en', reciter: 7, script: 'qpc', mode: 'mushaf' });
});
