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

it('IndoPak shows only in its own font: the Uthmani text until it’s in, and for good if it can’t be (#27, 17 Dec)', async () => {
  const { ReaderText } = await import('./ReaderText');
  const { defaultReaderSettings } = await import('../../lib/quranReader');
  let arrive: (faces: unknown[]) => void = () => undefined;
  let refuse: () => void = () => undefined;
  const load = vi.fn(() => new Promise<unknown[]>((resolve, reject) => { arrive = resolve; refuse = () => reject(new Error('network')); }));
  Object.defineProperty(document, 'fonts', { value: { add: vi.fn(), ready: Promise.resolve(), load, check: () => false }, configurable: true });
  const page: MushafPage = { page: 604, juz: 30, verses: [{ key: '112:1', text: 'Uthmani fixture', indoPak: 'IndoPak fixture', audio: null }] };

  for (const mode of ['mushaf', 'verse'] as const) {
    const reader = () => render(<ReaderText data={page} settings={{ ...defaultReaderSettings, mode, script: 'indopak' }} playing={null} />);
    let view = reader();
    expect(load).toHaveBeenLastCalledWith("1em 'Quran Foundation IndoPak'");
    expect(view.container.querySelector('[data-script="uthmani"]')?.textContent?.trim()).toBe('Uthmani fixture');
    arrive([{}]);
    await waitFor(() => expect(view.container.querySelector('[data-script="indopak"]')?.textContent?.trim()).toBe('IndoPak fixture'));
    view.unmount();

    view = reader();
    refuse();
    await new Promise((done) => { setTimeout(done, 0); });
    expect(screen.getByText('Uthmani fixture')).toBeTruthy();
    expect(screen.queryByText('IndoPak fixture')).toBeNull();
    view.unmount();
  }
});
