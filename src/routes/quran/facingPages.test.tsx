import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import type { MushafPage, ReaderProgress, readerContent } from '../../lib/quranReader';
import { MushafReader } from './Reader';
import { facingPage } from './facingPages';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('keeps the last page and the daily page limit out of a spread', () => {
  expect(facingPage(604, true, true)).toBeNull();
  expect(facingPage(12, false, true)).toBeNull();
  expect(facingPage(12, true, false)).toBeNull();
  expect(facingPage(12, true, true)).toBe(13);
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
