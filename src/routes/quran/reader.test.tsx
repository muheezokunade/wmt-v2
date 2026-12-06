import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { MushafReader } from './Reader';
import { wordAt, type readerContent, type ReaderProgress } from '../../lib/quranReader';
import * as ayahCard from '../../lib/ayahCard';

vi.mock('../../lib/ayahCard', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/ayahCard')>()), drawAyahCard: vi.fn() }));

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const data: ReaderProgress = {
  progress: { today: '2026-12-07', page: 604, start_page: 604, today_pages: 0, month_pages: 0, monthly_goal: 60,
    focus: '', unit: 'ayat', target: 30, memorised: 0, streak: 0 },
  action: null, actions: [{ id: 'faith-action', title: 'Read Qur’an' }],
};
const load: typeof readerContent = async <T,>(path: string) => {
  if (path === '/v1/reciters') return [{ id: 7, name: 'Reciter', style: null }] as T;
  const page = path.includes('/604') ? 604 : 1;
  return { page, juz: page === 604 ? 30 : 1, verses: [
    { key: '1:1', text: 'First ayah fixture', audio: 'https://example.test/1.mp3' },
    { key: '1:2', text: 'Second ayah fixture', audio: 'https://example.test/2.mp3' },
  ] } as T;
};

function renderReader() {
  const onSave = vi.fn(async () => undefined);
  const onLink = vi.fn(async () => undefined);
  const view = render(<QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><MushafReader data={data} backTo="/today" load={load} onSave={onSave} onSettings={vi.fn()} onLink={onLink} onReload={vi.fn()} /></MemoryRouter>
  </QueryClientProvider>);
  return { ...view, onSave, onLink };
}

it('highlights the ayah being played, advances through the page and turns to the next (G-15c)', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  const { container } = renderReader();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Play recitation' }));
  expect(screen.getByText('First ayah fixture').getAttribute('data-playing')).toBe('true');
  fireEvent.ended(container.querySelector('audio')!);
  expect(screen.getByText('Second ayah fixture').getAttribute('data-playing')).toBe('true');
  fireEvent.ended(container.querySelector('audio')!);
  // The page ends: it turns by itself and the recitation carries on from the new page's first ayah.
  expect(await screen.findByText('Page 1 of 604 · Juz 1')).toBeTruthy();
  await waitFor(() => expect(screen.getByText('First ayah fixture').getAttribute('data-playing')).toBe('true'));
});

it('repeats each ayah N times, loops a range, and plays at the chosen speed (G-15c)', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  const { container } = renderReader();
  const user = userEvent.setup();
  await screen.findByText('First ayah fixture');
  const audio = container.querySelector('audio')!;
  await user.selectOptions(screen.getByLabelText('Repeat each ayah'), '3');
  await user.selectOptions(screen.getByLabelText('Speed'), '0.75');
  await user.click(screen.getByRole('button', { name: 'Play recitation' }));
  expect(audio.playbackRate).toBe(0.75);
  fireEvent.ended(audio);
  fireEvent.ended(audio);
  expect(screen.getByText('First ayah fixture').getAttribute('data-playing')).toBe('true');
  fireEvent.ended(audio);
  expect(screen.getByText('Second ayah fixture').getAttribute('data-playing')).toBe('true');

  await user.click(screen.getByRole('button', { name: 'Stop recitation' }));
  await user.selectOptions(screen.getByLabelText('Repeat each ayah'), '1');
  await user.selectOptions(screen.getByLabelText('Repeat ayat from'), '0');
  await user.selectOptions(screen.getByLabelText('Repeat ayat to'), '1');
  await user.click(screen.getByRole('button', { name: 'Play recitation' }));
  fireEvent.ended(audio);
  expect(screen.getByText('Second ayah fixture').getAttribute('data-playing')).toBe('true');
  fireEvent.ended(audio);
  // The range loops: back to its first ayah, and the page doesn't turn.
  expect(screen.getByText('First ayah fixture').getAttribute('data-playing')).toBe('true');
  expect(screen.getByText('Page 604 of 604 · Juz 30')).toBeTruthy();
});

it('opens on the saved page, wraps to page one and saves two pages with one action', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  const { onSave } = renderReader();
  const user = userEvent.setup();
  expect(await screen.findByText('Page 604 of 604 · Juz 30')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Next page' }));
  expect(await screen.findByText('Page 1 of 604 · Juz 1')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Done reading · log 2 pages' }));
  expect(await screen.findByText('Reading saved.')).toBeTruthy();
  expect(onSave).toHaveBeenCalledExactlyOnceWith(data.progress, expect.any(String), 2);
});

it('finds the word being recited from the segment timings (#99 follow-up 2)', () => {
  const segments: [number, number, number][] = [[1, 0, 800], [2, 800, 1500], [3, 1500, 2600]];
  expect(wordAt(segments, 0)).toBe(1);
  expect(wordAt(segments, 1200)).toBe(2);
  expect(wordAt(segments, 2600)).toBeNull();
  expect(wordAt(null, 100)).toBeNull();
});

it('puts the page first, then turning pages, then the settings, where a daily action is counted (#99 follow-ups 1 and 4)', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  const { container, onLink } = renderReader();
  const user = userEvent.setup();
  await screen.findByText('First ayah fixture');
  const order = [...container.querySelectorAll('[dir="rtl"], nav[aria-label="Mushaf pages"], [role="group"][aria-label="Reading mode"]')]
    .map((node) => node.getAttribute('aria-label') ?? 'page');
  expect(order).toEqual(['page', 'Mushaf pages', 'Reading mode']);
  expect(screen.queryByText('Link a daily action')).toBeNull();
  await user.click(screen.getByText('Reading settings'));
  await user.selectOptions(screen.getByLabelText('Count this toward a daily action'), 'faith-action');
  expect(onLink).toHaveBeenCalledWith('faith-action');
});

it('opens an ayah’s sheet: translation, tafsir on request, revision bank and share (G-16)', async () => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  const paths: string[] = [];
  const sheetLoad: typeof readerContent = async <T,>(path: string, signal: AbortSignal) => {
    paths.push(path);
    if (path === '/v1/ayah/1:2/translation/yo') return { text: 'Ọpẹ́ ni fún Allāhu', language: 'yo', name: 'Yoruba translation', source: 'QuranEnc.com', version: '1.0.2' } as T;
    if (path === '/v1/ayah/1:2/tafsir/ibn-kathir') return { text: '<p>Praise belongs to Allah.</p><script>alert(1)</script>', name: 'Ibn Kathir (Abridged)', language: 'en' } as T;
    return load<T>(path, signal);
  };
  const onSaveAyah = vi.fn(async () => undefined);
  const share = vi.fn(async () => undefined);
  Object.defineProperty(navigator, 'share', { value: share, configurable: true });
  render(<QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><MushafReader data={{ ...data, preferences: { mode: 'verse', script: 'uthmani', arabic_size: 2, translation_size: 2, show_translation: false, reciter: null } }}
      backTo="/today" load={sheetLoad} onSave={vi.fn()} onSettings={vi.fn()} onLink={vi.fn()} onReload={vi.fn()}
      language="yo" savedAyahs={[]} onSaveAyah={onSaveAyah} /></MemoryRouter>
  </QueryClientProvider>);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Ayah 1:2: translation and tafsir' }));
  expect(paths.some((p) => p.startsWith('/v1/mushaf/604?lang=yo'))).toBe(true);
  expect(await screen.findByText('Ọpẹ́ ni fún Allāhu')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'QuranEnc.com' }).getAttribute('href')).toBe('https://quranenc.com/');
  await user.click(screen.getByRole('button', { name: 'Ibn Kathir' }));
  expect(await screen.findByText('Praise belongs to Allah.')).toBeTruthy();
  expect(document.querySelector('dialog script')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Add to revision bank' }));
  expect(onSaveAyah).toHaveBeenCalledWith('1:2', 604);
  expect(await screen.findByRole('button', { name: 'Added to revision bank' })).toBeTruthy();
  // Share sends a WMT card (Muheez, 6 Dec): the image goes to the phone's share sheet, with the Yoruba credit.
  Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
  vi.mocked(ayahCard.drawAyahCard).mockResolvedValueOnce({ blob: new Blob(['png'], { type: 'image/png' }) });
  await user.click(screen.getByRole('button', { name: 'Share card' }));
  await waitFor(() => expect(share).toHaveBeenCalledWith({ files: [expect.any(File)], text: 'Qur’an 1:2 · We Move Tomorrow' }));
  expect(vi.mocked(ayahCard.drawAyahCard).mock.calls[0]?.[0]).toMatchObject({ key: '1:2', translation: 'Ọpẹ́ ni fún Allāhu',
    credit: 'Yoruba translation 1.0.2 · QuranEnc.com', size: 'feed' });
  // Too long for one card with its translation: Arabic only, or the link.
  vi.mocked(ayahCard.drawAyahCard).mockResolvedValueOnce({ tooLong: true });
  await user.selectOptions(screen.getByLabelText('Card size'), 'story');
  await user.click(screen.getByRole('button', { name: 'Share card' }));
  expect(await screen.findByText(/too long for one card with its translation/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Share the link' }));
  expect(share).toHaveBeenLastCalledWith({ title: 'Qur’an 1:2', url: 'https://quran.com/1:2' });
  await user.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByText('Ọpẹ́ ni fún Allāhu')).toBeNull();
});

it('puts a surah banner, and the basmalah where the surah has one, before each surah that starts on the page (reviewer, 5 Dec)', async () => {
  const { ReaderText } = await import('./ReaderText');
  const { defaultReaderSettings } = await import('../../lib/quranReader');
  const page = { page: 604, juz: 30, verses: [
    { key: '112:4', text: 'Last ayah of one surah', audio: null },
    { key: '113:1', text: 'First ayah of the next', audio: null },
    { key: '9:1', text: 'A surah without basmalah', audio: null },
  ], surahs: [
    { key: '113:1', name: 'Next surah name', bismillah: 'Basmalah line' },
    { key: '9:1', name: 'Tawbah name', bismillah: null },
  ] };
  for (const mode of ['mushaf', 'verse'] as const) {
    const { container, unmount } = render(<ReaderText data={page} settings={{ ...defaultReaderSettings, mode, script: 'uthmani' }} playing={null} />);
    const text = container.textContent ?? '';
    expect(text.indexOf('Last ayah of one surah')).toBeLessThan(text.indexOf('Next surah name'));
    expect(text.indexOf('Next surah name')).toBeLessThan(text.indexOf('Basmalah line'));
    expect(text.indexOf('Basmalah line')).toBeLessThan(text.indexOf('First ayah of the next'));
    expect(container.querySelectorAll('[data-kind="surah"]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-kind="bismillah"]')).toHaveLength(1);
    // The ayah's own text is unchanged: the banner is layout beside it.
    expect(screen.getByText('First ayah of the next', { exact: false }).textContent?.trim()).toBe('First ayah of the next');
    unmount();
  }
});
