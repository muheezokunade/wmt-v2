import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MushafPage, ReaderProgress } from '../../lib/quranReader';

// The member's reader (not the website preview): page text comes from the reader Worker via readerContent.
const pages = new Map<number, (page: MushafPage) => void>();
vi.mock('../../lib/quranReader', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/quranReader')>()),
  readerContent: vi.fn(async (path: string) => {
    if (path === '/v1/reciters') return [];
    const page = Number(/\/v1\/mushaf\/(\d+)/.exec(path)?.[1]);
    return await new Promise((resolve) => pages.set(page, resolve));
  }),
}));
const { MushafReader } = await import('./Reader');

const requested: string[] = [];
beforeEach(() => {
  requested.length = 0;
  pages.clear();
  vi.stubGlobal('FontFace', class {
    constructor(_family: string, source: string) { requested.push(/p(\d+)\.woff2/.exec(source)?.[1] ?? source); }
    load() { return Promise.resolve(this); }
  });
  Object.defineProperty(document, 'fonts', { value: { add: vi.fn(), ready: Promise.resolve() }, configurable: true });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const data: ReaderProgress = {
  progress: { today: '2026-12-15', page: 3, start_page: 3, today_pages: 0, month_pages: 0, monthly_goal: 60,
    focus: '', unit: 'ayat', target: 30, memorised: 0, streak: 0 },
  action: null, actions: [],
};
const pageData = (page: number): MushafPage => ({ page, juz: 1, verses: [{ key: '2:' + page, text: 'Ayah fixture ' + page, audio: null }],
  lines: [[{ key: '2:' + page, glyph: '&#xFB51;', text: 'Ayah fixture ' + page }]] });

it('G-15 speed: a page’s Mushaf font loads with its text, and the next page’s once it is in', async () => {
  render(<QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><MushafReader data={data} backTo="/today" onSave={vi.fn()} onSettings={vi.fn()} onLink={vi.fn()} onReload={vi.fn()} /></MemoryRouter>
  </QueryClientProvider>);

  // Page 3's text is still on its way: its font is already being fetched, not after the text comes.
  await waitFor(() => expect(pages.has(3)).toBe(true));
  expect(requested).toEqual(['3']);

  // Page 3 shows: page 4's font comes ahead of the turn, with page 4's text.
  pages.get(3)!(pageData(3));
  expect(await screen.findByRole('region', { name: 'Mushaf page 3' })).toBeTruthy();
  await waitFor(() => expect(requested).toContain('4'));
  expect(requested.filter((page) => page === '3')).toHaveLength(1);
});
