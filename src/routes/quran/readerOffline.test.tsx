// QURAN-WALK 1 (Reviewer, #830 25 Dec 21:56): offline, a page not saved yet says why it waits instead of "Loading page…"
// for good, and opens by itself once she's back online. Previous still turns to a page already open.
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MushafReader } from './Reader';
import type { readerContent, ReaderProgress } from '../../lib/quranReader';

const OFFLINE = 'You’re offline. This page opens when you’re back online.';
beforeEach(() => window.localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.localStorage.clear(); act(() => onlineManager.setOnline(true)); });

const data: ReaderProgress = {
  progress: { today: '2026-12-17', page: 1, start_page: 1, today_pages: 0, month_pages: 0, monthly_goal: 60,
    focus: '', unit: 'ayat', target: 30, memorised: 0, streak: 0 },
  action: null, actions: [],
};
const pageOf = (n: number) => ({ page: n, juz: 1, verses: [{ key: `${n}:1`, text: `Page ${n} fixture`, audio: null }] });
const load = vi.fn(async <T,>(path: string) => {
  if (path === '/v1/reciters') return await new Promise<T>(() => undefined);
  return pageOf(Number(/\/v1\/mushaf\/(\d+)/.exec(path)![1])) as T;
});
let client: QueryClient;
const renderReader = () => render(<QueryClientProvider client={client = new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <MemoryRouter><MushafReader data={data} backTo="/today" load={load as typeof readerContent}
    onSave={vi.fn()} onSettings={vi.fn()} onLink={vi.fn()} onReload={vi.fn()} /></MemoryRouter>
</QueryClientProvider>);

it('opened offline, a page not saved says why it waits, then opens by itself when she is back online', async () => {
  act(() => onlineManager.setOnline(false));
  renderReader();
  expect(await screen.findByText(OFFLINE)).toBeTruthy();
  expect(screen.queryByText('Loading page…')).toBeNull();
  act(() => onlineManager.setOnline(true));
  expect(await screen.findByText(/Page 1 fixture/)).toBeTruthy();
  expect(screen.queryByText(OFFLINE)).toBeNull();
});

it('turning to a page not saved while offline says so once, and Previous goes back to the page already open', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  renderReader();
  expect(await screen.findByText(/Page 1 fixture/)).toBeTruthy();
  act(() => onlineManager.setOnline(false));
  // The reader saved page 2 ahead; take it away, as for a page she has never opened.
  client.getQueryCache().findAll().filter((q) => JSON.stringify(q.queryKey).includes('2')).forEach((q) => client.removeQueries({ queryKey: q.queryKey, exact: true }));
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Next page' }));
  expect(await screen.findByText(OFFLINE)).toBeTruthy();
  expect(screen.getAllByRole('status').filter((el) => el.textContent === OFFLINE)).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: 'Previous page' }));
  expect(await screen.findByText(/Page 1 fixture/)).toBeTruthy();
  expect(screen.queryByText(OFFLINE)).toBeNull();
});
