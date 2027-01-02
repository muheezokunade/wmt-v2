import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MushafReader } from './Reader';
import { ReaderPageUnavailable, wordAt, type readerContent, type ReaderProgress } from '../../lib/quranReader';
import * as ayahCard from '../../lib/ayahCard';

vi.mock('../../lib/ayahCard', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/ayahCard')>()), drawAyahCard: vi.fn(), ayahCardFits: vi.fn() }));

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

it('highlights the ayah being played, advances through the page and turns to the next (G-15c c2)', async () => {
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
  expect(await screen.findByText(/· Juz 1 · Page 1$/)).toBeTruthy();
  await waitFor(() => expect(container.querySelector('[data-playing]')).not.toBeNull());
});

it('repeats each ayah N times, loops a range, and plays at the chosen speed (G-15c c2)', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  const { container } = renderReader();
  const user = userEvent.setup();
  await screen.findByText('First ayah fixture');
  const audio = container.querySelector('audio')!;
  await user.click(screen.getByRole('button', { name: 'Reading settings' }));
  await user.selectOptions(screen.getByLabelText('Repeat each ayah'), '3');
  await user.selectOptions(screen.getByLabelText('Speed'), '0.75');
  await user.click(screen.getByRole('button', { name: 'Done' }));
  await user.click(screen.getByRole('button', { name: 'Play recitation' }));
  expect(audio.playbackRate).toBe(0.75);
  fireEvent.ended(audio);
  fireEvent.ended(audio);
  expect(screen.getByText('First ayah fixture').getAttribute('data-playing')).toBe('true');
  fireEvent.ended(audio);
  expect(screen.getByText('Second ayah fixture').getAttribute('data-playing')).toBe('true');

  await user.click(screen.getByRole('button', { name: 'Stop recitation' }));
  await user.click(screen.getByRole('button', { name: 'Reading settings' }));
  await user.selectOptions(screen.getByLabelText('Repeat each ayah'), '1');
  await user.selectOptions(screen.getByLabelText('Repeat ayat from'), '0');
  await user.selectOptions(screen.getByLabelText('Repeat ayat to'), '1');
  await user.click(screen.getByRole('button', { name: 'Done' }));
  await user.click(screen.getByRole('button', { name: 'Play recitation' }));
  fireEvent.ended(audio);
  expect(screen.getByText('Second ayah fixture').getAttribute('data-playing')).toBe('true');
  fireEvent.ended(audio);
  // The range loops: back to its first ayah, and the page doesn't turn.
  expect(screen.getByText('First ayah fixture').getAttribute('data-playing')).toBe('true');
  expect(screen.getByText(/· Juz 30 · Page 604$/)).toBeTruthy();
});

it('opens on the saved page, wraps to page one and saves two pages with one action', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  const { onSave } = renderReader();
  const user = userEvent.setup();
  expect(await screen.findByText(/· Juz 30 · Page 604$/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Next page' }));
  expect(await screen.findByText(/· Juz 1 · Page 1$/)).toBeTruthy();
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
  const order = [...container.querySelectorAll('[dir="rtl"], nav[aria-label="Mushaf pages"]')]
    .map((node) => node.getAttribute('aria-label') ?? 'page');
  expect(order).toEqual(['page', 'Mushaf pages']);
  // UI audit finding 10: mode and every setting live in one sheet behind the header's settings button.
  expect(screen.queryByRole('radiogroup', { name: 'Reading mode' })).toBeNull();
  expect(screen.queryByText('Link a daily action')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Reading settings' }));
  expect(within(screen.getByRole('dialog')).getByRole('radiogroup', { name: 'Reading mode' })).toBeTruthy();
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
  expect(screen.getByText('Yoruba translation · QuranEnc.com')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'QuranEnc.com' })).toBeNull();
  expect(paths.some((p) => p.includes('/tafsir/'))).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Tafsir' }));
  expect(screen.getAllByRole('radio').map((option) => option.textContent)).toEqual(['Ibn Kathir', 'As-Sa’di']);
  expect(await screen.findByText('Praise belongs to Allah.')).toBeTruthy();
  expect(screen.getByText('Ibn Kathir (Abridged) · Quran Foundation')).toBeTruthy();
  expect(document.querySelector('dialog script')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Save for revision' }));
  expect(onSaveAyah).toHaveBeenCalledWith('1:2', 604);
  expect(await screen.findByRole('button', { name: 'Saved for revision' })).toBeTruthy();
  // N-74: Share is its own step. It shows the WMT card first (CARD-02), and Share there sends that picture, already drawn.
  Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
  Object.assign(URL, { createObjectURL: () => 'blob:card', revokeObjectURL: () => undefined });
  vi.mocked(ayahCard.ayahCardFits).mockResolvedValueOnce(true);
  vi.mocked(ayahCard.drawAyahCard).mockResolvedValueOnce({ blob: new Blob(['png'], { type: 'image/png' }) });
  await user.click(screen.getByRole('button', { name: 'Share' }));
  let step = within(screen.getByRole('dialog', { name: 'Share your card' }));
  expect(await step.findByRole('img', { name: 'Your card: Al-Fatihah, ayah 2. Ọpẹ́ ni fún Allāhu' })).toBeTruthy();
  expect(share).not.toHaveBeenCalled();
  await user.click(step.getByRole('button', { name: 'Share' }));
  await waitFor(() => expect(share).toHaveBeenCalledWith({ files: [expect.any(File)], text: 'Qur’an 1:2 · We Move Tomorrow' }));
  expect(vi.mocked(ayahCard.drawAyahCard).mock.calls[0]?.[0]).toMatchObject({ key: '1:2', translation: 'Ọpẹ́ ni fún Allāhu',
    size: 'feed', credit: 'Yoruba translation', photo: null });
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Share your card' })).toBeNull());
  // N-75: too long to read on one card with its translation: as text, or a card with the Arabic alone.
  // On a post, a status that holds all of it comes first.
  const longer = (card: ayahCard.AyahCard) => Promise.resolve(card.size === 'story' && Boolean(card.translation));
  vi.mocked(ayahCard.ayahCardFits).mockImplementation(longer);
  await user.click(screen.getByRole('button', { name: 'Share' }));
  step = within(screen.getByRole('dialog', { name: 'Share your card' }));
  expect(await step.findByText('This ayah is too long for a post. It fits a status or story.')).toBeTruthy();
  vi.mocked(ayahCard.drawAyahCard).mockRejectedValueOnce(new Error('canvas')).mockResolvedValue({ blob: new Blob(['png'], { type: 'image/png' }) });
  await user.click(step.getByRole('button', { name: 'Make a status card' }));
  expect((step.getByRole('radio', { name: 'Status / story' })).getAttribute('aria-checked')).toBe('true');
  // A card that couldn't be drawn is only about that card.
  expect(await step.findByRole('alert')).toBeTruthy();
  await user.click(step.getByRole('radio', { name: 'Post (WhatsApp, feed)' }));
  expect(await step.findByText(/too long for a post/)).toBeTruthy();
  expect(step.queryByRole('alert')).toBeNull();
  // Neither holds the translation.
  vi.mocked(ayahCard.ayahCardFits).mockImplementation((card) => Promise.resolve(!card.translation));
  await user.click(step.getByRole('radio', { name: 'Status / story' }));
  expect(await step.findByText('With its translation, this ayah is too long to read on one card.')).toBeTruthy();
  expect(step.getByRole('button', { name: 'Make a card with the Arabic only' })).toBeTruthy();
  await user.click(step.getByRole('button', { name: 'Share as text' }));
  expect(share).toHaveBeenLastCalledWith({ text: expect.stringMatching(/Ọpẹ́ ni fún Allāhu\n\(Yoruba translation\)\n\nQur’an 1:2 · Al-Fatihah$/) as string });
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

it('explains a pre-live page limitation without counting the page', async () => {
  const missing: typeof readerContent = async <T,>(path: string) => {
    if (path === '/v1/reciters') return [] as T;
    throw new ReaderPageUnavailable();
  };
  const onSave = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><MushafReader data={data} backTo="/today" load={missing}
      onSave={onSave} onSettings={vi.fn()} onLink={vi.fn()} onReload={vi.fn()} /></MemoryRouter>
  </QueryClientProvider>);
  expect(await screen.findByText('This page isn’t available on the test server.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Log pages I read elsewhere' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Done reading/ })).toBeNull(); // N-71
  expect(onSave).not.toHaveBeenCalled();
});

it('shows text before reciters, warms the next page and only saves pages that loaded', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  let resolveNext!: (value: unknown) => void;
  const next = new Promise((resolve) => { resolveNext = resolve; });
  const fetchPage = vi.fn(async <T,>(path: string) => {
    if (path === '/v1/reciters') return await new Promise<T>(() => undefined);
    if (path.startsWith('/v1/mushaf/1?')) return await next as T;
    return { page: 604, juz: 30, verses: [{ key: '112:1', text: 'Visible first page', audio: null }] } as T;
  });
  const onSave = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><MushafReader data={data} backTo="/today" load={fetchPage as typeof readerContent}
      onSave={onSave} onSettings={vi.fn()} onLink={vi.fn()} onReload={vi.fn()} /></MemoryRouter>
  </QueryClientProvider>);
  const user = userEvent.setup();
  expect(await screen.findByText(/Visible first page/)).toBeTruthy();
  await waitFor(() => expect(fetchPage).toHaveBeenCalledWith('/v1/mushaf/1?lang=en', expect.any(AbortSignal)));
  await user.click(screen.getByRole('button', { name: 'Next page' }));
  expect(screen.getByText('Loading page…')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Done reading/ })).toHaveProperty('disabled', true);
  expect(onSave).not.toHaveBeenCalled();
  resolveNext({ page: 1, juz: 1, verses: [{ key: '1:1', text: 'Visible next page', audio: null }] });
  expect(await screen.findByText(/Visible next page/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Done reading · log 2 pages' }));
  expect(onSave).toHaveBeenCalledExactlyOnceWith(data.progress, expect.any(String), 2);
  expect(fetchPage.mock.calls.filter(([path]) => path === '/v1/mushaf/1?lang=en')).toHaveLength(1);
});

it('shows the matching translation in QPC verse mode when the recited page omits it', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  const translatedPage = vi.fn(async <T,>(path: string) => {
    if (path === '/v1/reciters') return [{ id: 7, name: 'Reciter', style: null }] as T;
    return { page: 604, juz: 30, verses: path.includes('reciter=7')
      ? [{ key: '112:2', text: 'Second ayah', translation: null, audio: 'https://example.test/2.mp3' }]
      : [{ key: '112:1', text: 'First ayah', translation: 'First translation', audio: null },
         { key: '112:2', text: 'Second ayah', translation: 'Second translation', audio: null }],
    } as T;
  });
  render(<QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><MushafReader data={data} backTo="/today" load={translatedPage as typeof readerContent}
      onSave={vi.fn()} onSettings={vi.fn()} onLink={vi.fn()} onReload={vi.fn()} /></MemoryRouter>
  </QueryClientProvider>);
  const user = userEvent.setup();
  await waitFor(() => expect(translatedPage).toHaveBeenCalledWith(
    '/v1/mushaf/604?lang=en&reciter=7', expect.any(AbortSignal)));
  await user.click(screen.getByRole('button', { name: 'Reading settings' }));
  await user.click(screen.getByRole('radio', { name: 'Verse by verse' }));
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(await screen.findByText('Second translation')).toBeTruthy();
  expect(screen.getByText('First translation')).toBeTruthy();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Play recitation' })).toHaveProperty('disabled', false));
  await user.click(screen.getByRole('button', { name: 'Reading settings' }));
  await user.click(screen.getByLabelText('Show translation'));
  expect(screen.queryByText('Second translation')).toBeNull();
});

describe('PAGES-READ: their place, their count, and going back', () => {
  const pageLoad: typeof load = async <T,>(path: string) => {
    if (path === '/v1/reciters') return [] as T;
    const page = Number(/mushaf\/(\d+)/.exec(path)![1]);
    return { page, juz: 1, verses: [{ key: `2:${page}`, text: `Ayah fixture ${page}`, audio: null }] } as T;
  };
  function open(khatm: number, place?: { page: number; browse?: boolean }) {
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    const onSave = vi.fn(async () => undefined);
    const onPlace = vi.fn();
    const progress = { ...data.progress, page: khatm };
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
      <MushafReader data={{ ...data, progress }} backTo="/today" load={pageLoad} onSave={onSave} onPlace={onPlace} onSettings={vi.fn()}
        onLink={vi.fn()} onReload={vi.fn()} resume={place && { ...place, trackedTo: '/read?track=1' }} />
    </MemoryRouter></QueryClientProvider>);
    return { onSave, onPlace, progress, user: userEvent.setup() };
  }
  const on = (page: number) => screen.findByText(new RegExp(`· Page ${page}$`));
  const press = (name: string) => screen.getByRole('button', { name });

  it('counts from where the khatm stopped when their place is ahead of it', async () => {
    const { onSave, onPlace, progress, user } = open(3, { page: 17 });
    await on(17);
    expect(screen.getByText('Pages 3 to 17, from where your khatm stopped')).toBeTruthy();
    await user.click(press('Next page'));
    await on(18);
    await user.click(press('Done reading · log 16 pages'));
    expect(await screen.findByText('Reading saved.')).toBeTruthy();
    expect(onSave).toHaveBeenCalledExactlyOnceWith(progress, expect.any(String), 16);
    expect(onPlace).toHaveBeenLastCalledWith(19);
  });
  it.each([[17, undefined], [3, { page: 17 }]] as const)('goes back from page 17 to check a page, and keeps their place (khatm at %s)', async (khatm, place) => {
    const { onSave, onPlace, user } = open(khatm, place);
    await on(17);
    for (const page of [16, 15]) { await user.click(press('Previous page')); await on(page); }
    expect(screen.queryByRole('button', { name: /Done reading/ })).toBeNull();
    expect(onPlace.mock.calls.every(([page]) => page === 17)).toBe(true);
    await user.click(press('Back to page 17'));
    await on(17);
    expect(screen.getByRole('button', { name: /Done reading/ })).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });
  it('stops at page 1', async () => {
    const { user } = open(2);
    await on(2);
    await user.click(press('Previous page'));
    await on(1);
    expect(press('Previous page')).toHaveProperty('disabled', true);
  });
  it.each([[{ page: 17, browse: true }], [{ page: 562 }]])('counts nothing for a page looked up, or a place far ahead: %o', async (place) => {
    open(3, place);
    await on(place.page);
    expect(screen.queryByRole('button', { name: /Done reading/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Resume at page 3' })).toBeTruthy();
  });
});
