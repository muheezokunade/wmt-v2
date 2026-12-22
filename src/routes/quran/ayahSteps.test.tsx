import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { MushafReader } from './Reader';
import { neighbourAyah } from '../../lib/quranIndex';
import type { readerContent, ReaderProgress } from '../../lib/quranReader';

vi.mock('../../lib/ayahCard', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/ayahCard')>()), drawAyahCard: vi.fn() }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const data: ReaderProgress = {
  progress: { today: '2026-12-17', page: 1, start_page: 1, today_pages: 0, month_pages: 0, monthly_goal: 60,
    focus: '', unit: 'ayat', target: 30, memorised: 0, streak: 0 },
  preferences: { mode: 'verse', script: 'uthmani', arabic_size: 2, translation_size: 2, show_translation: false, reciter: null },
  action: null, actions: [],
};

it('G-15c: the ayah before and after, across surahs and pages, and none past either end of the Mushaf', () => {
  expect(neighbourAyah('1:6', 1)).toBe('1:7');
  expect(neighbourAyah('1:7', 1)).toBe('2:1');
  expect(neighbourAyah('2:1', -1)).toBe('1:7');
  expect(neighbourAyah('2:286', 1)).toBe('3:1');
  expect(neighbourAyah('1:1', -1)).toBeNull();
  expect(neighbourAyah('114:6', 1)).toBeNull();
  expect(neighbourAyah('114:7', 1)).toBeNull();
});

it('G-15c: the study sheet moves to the next and previous ayah by button or arrow key, announces it, and copies the ayah', async () => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  const paths: string[] = [];
  const load = vi.fn(async <T,>(path: string) => {
    paths.push(path);
    if (path === '/v1/reciters') return [] as T;
    if (path.startsWith('/v1/mushaf/1?')) return { page: 1, juz: 1, verses: [
      { key: '1:6', text: 'Arabic of 1:6', audio: null }, { key: '1:7', text: 'Arabic of 1:7', audio: null },
    ] } as T;
    if (path.startsWith('/v1/mushaf/2?')) return { page: 2, juz: 1, verses: [{ key: '2:1', text: 'Arabic of 2:1', audio: null }] } as T;
    const translation = /^\/v1\/ayah\/(\d+:\d+)\/translation\/en$/.exec(path);
    if (translation) return { text: '<p>Meaning of ' + translation[1] + '<sup>1</sup></p>', name: 'Saheeh International', source: 'Quran Foundation', language: 'en' } as T;
    if (path.includes('/words/')) return { words: [] } as T;
    throw new Error('unexpected ' + path);
  });
  render(<QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><MushafReader data={data} backTo="/today" load={load as typeof readerContent}
      onSave={vi.fn()} onSettings={vi.fn()} onLink={vi.fn()} onReload={vi.fn()} /></MemoryRouter>
  </QueryClientProvider>);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Ayah 1:6: translation and tafsir' }));
  const sheet = screen.getByRole('dialog');
  const steps = within(sheet).getByRole('navigation', { name: 'Other ayat' });
  expect(within(steps).getByRole('button', { name: 'Previous ayah, Al-Fatihah, ayah 5' }).getAttribute('aria-keyshortcuts')).toBe('ArrowRight');

  await user.click(within(steps).getByRole('button', { name: 'Next ayah, Al-Fatihah, ayah 7' }));
  expect(await within(sheet).findByRole('heading', { name: 'Al-Fatihah, ayah 7' })).toBeTruthy();
  expect(within(sheet).getByText('Arabic of 1:7').getAttribute('lang')).toBe('ar');
  expect(within(sheet).getByText('Al-Fatihah, ayah 7', { selector: 'p' }).getAttribute('aria-live')).toBe('polite');

  // The next ayah starts surah 2 on page 2, which the sheet loads like any page.
  await user.keyboard('{ArrowLeft}');
  expect(await within(sheet).findByRole('heading', { name: 'Al-Baqarah, ayah 1' })).toBeTruthy();
  expect(within(sheet).getByText('Arabic of 2:1')).toBeTruthy();
  expect(paths).toContain('/v1/mushaf/2?lang=en');
  await user.keyboard('{ArrowRight}');
  expect(await within(sheet).findByRole('heading', { name: 'Al-Fatihah, ayah 7' })).toBeTruthy();

  // Arrow keys on a tab are the tab's own.
  within(sheet).getByRole('tab', { name: 'Ayah' }).focus();
  await user.keyboard('{ArrowLeft}');
  expect(within(sheet).getByRole('heading', { name: 'Al-Fatihah, ayah 7' })).toBeTruthy();

  // And on a set of choices, like whose tafsir. The sheet goes to the tafsir when it opens, and then stays put.
  const scrolled = vi.fn();
  Element.prototype.scrollIntoView = scrolled;
  await user.click(within(sheet).getByRole('button', { name: 'Tafsir' }));
  await within(sheet).findByText('Tafsir is unavailable.', { exact: false });
  const before = scrolled.mock.calls.length;
  expect(before).toBeGreaterThan(0);
  within(sheet).getByRole('radio', { name: 'Ibn Kathir' }).focus();
  await user.keyboard('{ArrowRight}');
  expect(within(sheet).getByRole('radio', { name: 'As-Sa’di' }).getAttribute('aria-checked')).toBe('true');
  expect(within(sheet).getByRole('heading', { name: 'Al-Fatihah, ayah 7' })).toBeTruthy();
  await within(sheet).findByText('Tafsir is unavailable.', { exact: false });
  await user.click(within(steps).getByRole('button', { name: 'Previous ayah, Al-Fatihah, ayah 6' }));
  await user.click(within(steps).getByRole('button', { name: 'Next ayah, Al-Fatihah, ayah 7' }));
  await within(sheet).findByText('Tafsir is unavailable.', { exact: false });
  expect(scrolled.mock.calls.length).toBe(before);

  await within(sheet).findByText('Meaning of 1:7');
  await user.click(within(sheet).getByRole('button', { name: 'Copy Al-Fatihah, ayah 7' }));
  expect(await within(sheet).findByText('Al-Fatihah, ayah 7 copied.')).toBeTruthy();
  expect(await navigator.clipboard.readText()).toBe('Arabic of 1:7\n\nMeaning of 1:7\n(Saheeh International)\n\nQur’an 1:7 · Al-Fatihah');
});
