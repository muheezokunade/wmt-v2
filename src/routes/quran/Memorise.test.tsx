import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import type { readerContent } from '../../lib/quranReader';
import type { QuranWrite } from '../../lib/quran';
import { Memorise } from './Memorise';
import { LogRevision } from './Revision';

afterEach(cleanup);

it('keeps unrevealed words out of the page and resets practice when switching method', async () => {
  const load: typeof readerContent = async <T,>() => ({
    page: 1, juz: 1, verses: [{ key: '1:1', text: 'بِسْمِ ٱللَّهِ', audio: null }],
  }) as T;
  const user = userEvent.setup();
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <Memorise initialPage={1} backTo="/grow/quran" load={load} />
  </MemoryRouter></QueryClientProvider>);
  await user.click(await screen.findByRole('button', { name: 'Reveal Al-Fatihah, ayah 1' }));
  expect(screen.getByText('بِسْمِ ٱللَّهِ')).toBeTruthy();
  await user.click(screen.getByRole('tab', { name: 'By word' }));
  expect(screen.queryByText('بِسْمِ ٱللَّهِ')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Reveal word 1 of Al-Fatihah, ayah 1' }));
  expect(screen.getByText('بِسْمِ')).toBeTruthy();
  expect(screen.queryByText('ٱللَّهِ')).toBeNull();
});

it('N-63: one list that says how much is revealed, with Reveal all until something is', async () => {
  const load: typeof readerContent = async <T,>() => ({
    page: 604, juz: 30, verses: [{ key: '112:1', text: 'قُلْ هُوَ', audio: null }, { key: '113:1', text: 'قُلْ أَعُوذُ', audio: null }],
  }) as T;
  const user = userEvent.setup();
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <Memorise initialPage={604} backTo="/grow/quran" load={load} />
  </MemoryRouter></QueryClientProvider>);
  expect(await screen.findByText('0 of 2 revealed')).toBeTruthy();
  expect(screen.getByText('Al-Ikhlas · Page 604')).toBeTruthy();
  expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Al-Ikhlas', 'Al-Falaq']);
  expect(screen.queryByRole('button', { name: 'Hide all' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Reveal Al-Falaq, ayah 1' }));
  expect(screen.getByText('1 of 2 revealed')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Hide all' }));
  expect(screen.queryByText('قُلْ أَعُوذُ')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Reveal all' }));
  expect(screen.getByText('2 of 2 revealed')).toBeTruthy();
  await user.click(screen.getByRole('tab', { name: 'By word' }));
  expect(screen.getByText('0 of 4 words revealed')).toBeTruthy();
});

it('N-70, N-71: turns pages the way the Mushaf does, and says plainly when a page didn’t load', async () => {
  const load: typeof readerContent = async () => { throw new Error('offline'); };
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <Memorise initialPage={2} backTo="/grow/quran" load={load} />
  </MemoryRouter></QueryClientProvider>);
  expect(await screen.findByText('We couldn\'t load this page. Check your connection and try again.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Log pages I read elsewhere' })).toBeTruthy();
  expect(screen.queryByText(/revealed/)).toBeNull();
  const [next, previous] = within(screen.getByRole('navigation', { name: 'Practice pages' })).getAllByRole('button');
  expect([next, previous].map((button) => button!.getAttribute('aria-label'))).toEqual(['Next page', 'Previous page']);
});

const twoPages = { surah: 2, first: 5, last: 6, firstPage: 2, lastPage: 3 };
const practise = (load: typeof readerContent, save: QuranWrite) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
  <Memorise initialPage={2} range={twoPages} backTo="/grow/quran/revision" load={load}
    after={<LogRevision log={{ id: 'a', portion: 'Al-Baqarah 5–6', unit: 'ayat' }} today="2026-12-22" save={save} />} />
</MemoryRouter></QueryClientProvider>);

it('a revision can be logged even when its page didn’t load', async () => {
  practise(async () => { throw new Error('offline'); }, vi.fn());
  expect(await screen.findByText(/We couldn't load this page/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Log revision' })).toBeTruthy();
});

it('logs a revision once, from any page of the portion', async () => {
  const user = userEvent.setup();
  const save = vi.fn(async () => undefined);
  practise(async <T,>(path: string) => ({ page: path.endsWith('/2') ? 2 : 3, juz: 1,
    verses: [{ key: path.endsWith('/2') ? '2:5' : '2:6', text: 'نص', audio: null }] }) as T, save);
  await screen.findByText('0 of 1 revealed');
  await user.click(screen.getByRole('radio', { name: /Firm$/ }));
  await user.click(screen.getByRole('button', { name: 'Log revision' }));
  expect(await screen.findByText(/^Revision logged/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Next page' }));
  expect(await screen.findByText(/Page 3$/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Previous page' }));
  expect(screen.getByText(/^Revision logged/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Log revision' })).toBeNull();
  expect(save).toHaveBeenCalledOnce();
});
