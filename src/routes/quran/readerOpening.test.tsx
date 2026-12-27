import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MushafReader } from './Reader';
import type { readerContent, ReaderProgress } from '../../lib/quranReader';

beforeEach(() => window.localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.localStorage.clear(); });

// The isti'adha isn't an ayah, so the app keeps it written in (QURAN-TEXT-OUT, Reviewer 27 Dec 15:00).
const ISTIADHA = 'أَعُوذُ بِٱللَّهِ مِنَ ٱلشَّيْطَٰنِ ٱلرَّجِيمِ';
// Stand-in for the QPC Hafs words the reader API sends: the opening has to show these characters, unchanged.
const API_BISMILLAH = 'رسالة كرسي سيارة مكتبة';
const data: ReaderProgress = {
  progress: { today: '2026-12-17', page: 1, start_page: 1, today_pages: 0, month_pages: 0, monthly_goal: 60,
    focus: '', unit: 'ayat', target: 30, memorised: 0, streak: 0 },
  action: null, actions: [],
};

function renderReader(load: typeof readerContent) {
  return render(<QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><MushafReader data={data} backTo="/today" load={load}
      onSave={vi.fn()} onSettings={vi.fn()} onLink={vi.fn()} onReload={vi.fn()} /></MemoryRouter>
  </QueryClientProvider>);
}

it('G-15d opening: the reader opens on the isti\'adha and the Bismillah exactly as the API last sent it, and page turns keep the plain placeholder', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  const pages = new Map<string, (value: unknown) => void>();
  const load = vi.fn(async <T,>(path: string) => {
    if (path === '/v1/reciters') return await new Promise<T>(() => undefined);
    return await new Promise<T>((resolve) => { pages.set(path, resolve as (value: unknown) => void); });
  });
  const first = renderReader(load as typeof readerContent);
  const opening = () => first.container.querySelector('[data-opening]');
  expect(opening()).not.toBeNull();
  expect(screen.getByText(ISTIADHA).getAttribute('lang')).toBe('ar');
  expect(screen.getByRole('status').textContent).toBe('Loading page…');
  // Nothing the API sent yet, so no Bismillah is made up.
  expect(opening()!.querySelector('[data-kind="bismillah"]')).toBeNull();

  pages.get('/v1/mushaf/1?lang=en')!({ page: 1, juz: 1, verses: [{ key: '1:1', text: 'Page one fixture', audio: null }],
    surahs: [{ key: '1:1', name: 'Opening name', bismillah: null }] });
  expect(await screen.findByText(/Page one fixture/)).toBeTruthy();
  expect(opening()).toBeNull();

  await userEvent.setup().click(screen.getByRole('button', { name: 'Next page' }));
  expect(screen.getByText('Loading page…')).toBeTruthy();
  expect(opening()).toBeNull();
  pages.get('/v1/mushaf/2?lang=en')!({ page: 2, juz: 1, verses: [{ key: '2:1', text: 'Page two fixture', audio: null }],
    headings: [{ before: 0, text: API_BISMILLAH, kind: 'bismillah' }] });
  expect(await screen.findByText(/Page two fixture/)).toBeTruthy();
  first.unmount();

  // Opening the reader again shows the API's Bismillah, character for character.
  renderReader(load as typeof readerContent);
  const shown = document.querySelector('[data-opening] [data-kind="bismillah"]');
  expect(shown?.textContent).toBe(API_BISMILLAH);
  expect(shown?.getAttribute('lang')).toBe('ar');
  expect(shown?.getAttribute('dir')).toBe('rtl');
});
