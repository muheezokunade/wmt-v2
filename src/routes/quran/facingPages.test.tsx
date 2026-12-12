import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import type { MushafPage, ReaderProgress, readerContent } from '../../lib/quranReader';
import { MushafReader } from './Reader';
import { facingPage } from './facingPages';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('pairs pages as a printed Mushaf does: odd on the right, even on the left (1|2, 3|4…)', () => {
  expect(facingPage(1, true, true)).toEqual({ page: 2, before: false });
  expect(facingPage(13, true, true)).toEqual({ page: 14, before: false });
  // #27 (12 Dec): an even page shows with the page before it, not after (12 → 11|12, never 12|13).
  expect(facingPage(12, true, true)).toEqual({ page: 11, before: true });
  expect(facingPage(2, true, true)).toEqual({ page: 1, before: true });
  expect(facingPage(604, true, true)).toEqual({ page: 603, before: true });
  expect(facingPage(603, true, true)).toEqual({ page: 604, before: false });
});

it('keeps the daily page limit and narrow screens out of a spread', () => {
  expect(facingPage(13, false, true)).toBeNull();
  expect(facingPage(12, true, false)).toBeNull();
  expect(facingPage(13, true, false)).toBeNull();
});

it('opening on an even page shows the page before it on the right, and counts only the new page', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  const data: ReaderProgress = {
    progress: {
      today: '2026-12-12', start_page: 1, page: 2, today_pages: 0, month_pages: 0, monthly_goal: 30,
      focus: '', unit: 'ayat', target: 10, memorised: 0, streak: 0,
    },
    action: null, actions: [],
  };
  const load: typeof readerContent = async <T,>(path: string) => {
    if (path === '/v1/reciters') return [] as T;
    const page = Number(/\/v1\/mushaf\/(\d+)/.exec(path)?.[1] ?? 0);
    return { page, juz: 1, verses: [{ key: `${page}:1`, text: `Page ${page}`, audio: null }] } as T;
  };
  const onSave = vi.fn(async () => undefined);
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <MushafReader data={data} backTo="/grow/quran" load={load} onSave={onSave}
      onSettings={vi.fn()} onLink={vi.fn()} onReload={vi.fn()} />
  </MemoryRouter></QueryClientProvider>);
  const right = await screen.findByRole('region', { name: 'Mushaf page 1' });
  const left = screen.getByRole('region', { name: 'Mushaf page 2' });
  // In the right-to-left spread the first page in the DOM is the right-hand one.
  expect(right.compareDocumentPosition(left) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText('Pages 1–2 of 604 · Juz 1')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Done reading · log 1 page' }));
  expect(onSave).toHaveBeenCalledExactlyOnceWith(data.progress, expect.any(String), 1);
});

it('counts the facing page only once its text is visible', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  const data: ReaderProgress = {
    progress: {
      today: '2026-12-07', start_page: 1, page: 1, today_pages: 0, month_pages: 0, monthly_goal: 30,
      focus: '', unit: 'ayat', target: 10, memorised: 0, streak: 0,
    },
    action: null, actions: [],
  };
  let resolveFacing!: (value: MushafPage) => void;
  const pendingPage = new Promise<MushafPage>((resolve) => { resolveFacing = resolve; });
  const load: typeof readerContent = async <T,>(path: string) => {
    if (path === '/v1/reciters') return [] as T;
    if (path.includes('/2?')) return await pendingPage as T;
    return { page: 1, juz: 1, verses: [{ key: '1:1', text: 'First page', audio: null }] } as T;
  };
  const onSave = vi.fn(async () => undefined);
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <MushafReader data={data} backTo="/grow/quran" load={load} onSave={onSave}
      onSettings={vi.fn()} onLink={vi.fn()} onReload={vi.fn()} />
  </MemoryRouter></QueryClientProvider>);
  expect(await screen.findByRole('region', { name: 'Mushaf page 1' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Done reading · log 1 page' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Next page' })).toHaveProperty('disabled', true);
  resolveFacing({ page: 2, juz: 1, verses: [{ key: '2:1', text: 'Facing page', audio: null }] });
  expect(await screen.findByRole('region', { name: 'Mushaf page 2' })).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Done reading · log 2 pages' }));
  expect(onSave).toHaveBeenCalledExactlyOnceWith(data.progress, expect.any(String), 2);
});
