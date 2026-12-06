import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { countAyah, focusProgress, focusSeconds, type FocusSession as DraftSession } from '../../lib/quranFocus';
import { focusAyahDetails } from '../../lib/quranFocusMetadata';
import { defaultReaderSettings, type readerContent } from '../../lib/quranReader';
import { FocusSession } from './FocusSession';
import { FocusCard } from './FocusCard';

const draft: DraftSession = {
  id: 'fixture', goal: { mode: 'verses', amount: 10 }, startedAt: 1000,
  startPage: 1, position: { page: 1, index: 0 }, verses: [], pages: [], fullPages: [],
};
const load: typeof readerContent = async <T,>(path: string) => (path === '/v1/reciters' ? [] : {
  page: 1, juz: 1, verses: [
    { key: '1:1', text: 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ', audio: null },
    { key: '1:2', text: 'ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ', audio: null },
  ],
}) as T;

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });

function renderFocus() {
  const onFinish = vi.fn(async () => ({ verses: 1, pages: 1, seconds: 20, khatm_page: 2, reached: false }));
  const result = render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <QueryClientProvider client={new QueryClient()}>
      <FocusSession draftKey="focus-test" preview start={{
        today: '2026-12-05', page: 1, start_page: 1, today_pages: 0, month_pages: 0, monthly_goal: 60,
        focus: '', unit: 'ayat', target: 30, memorised: 0, streak: 0,
      }} settings={defaultReaderSettings} backTo="/" load={load} onFinish={onFinish}
      actions={{ addRevision: vi.fn(), readNote: async () => '', saveNote: vi.fn() }} />
    </QueryClientProvider>
  </MemoryRouter>);
  return { ...result, onFinish };
}

describe('Focus session', () => {
  it('counts each ayah once and counts a page goal only after its last ayah', () => {
    const first = countAyah({ ...draft, goal: { mode: 'pages', amount: 1 } }, '1:1', false);
    expect(focusProgress(first, 0)).toBe(0);
    const last = countAyah(countAyah(first, '1:1', false), '1:2', true);
    expect(last.verses).toEqual(['1:1', '1:2']);
    expect(last.pages).toEqual([1]);
    expect(last.fullPages).toEqual([1]);
    expect(focusProgress(last, 0)).toBe(1);
  });

  it('uses elapsed wall time and calculates the juz and surah boundary', () => {
    expect(focusSeconds(1000, 66_000)).toBe(65);
    expect(focusAyahDetails('2:141')).toMatchObject({ juz: 1, juzLeft: 0, surahLeft: 145 });
    expect(focusAyahDetails('2:142')).toMatchObject({ juz: 2, verse: 142, total: 286 });
    expect(focusAyahDetails('114:6')).toMatchObject({ juz: 30, juzLeft: 0, surahLeft: 0 });
  });

  it('plays the selected ayah the chosen number of times', () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const verse = { key: '1:2', text: 'ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ', audio: 'https://example.test/ayah.mp3' };
    const view = render(<FocusCard preview page={{ page: 1, juz: 1, verses: [verse] }} verse={verse}
      settings={defaultReaderSettings} onSwipe={vi.fn()}
      actions={{ addRevision: vi.fn(), readNote: async () => '', saveNote: vi.fn() }} />);
    fireEvent.change(screen.getByLabelText('Repeat'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Play ayah' }));
    const audio = view.container.querySelector('audio')!;
    [1, 2, 3].forEach(() => fireEvent.ended(audio));
    expect(play).toHaveBeenCalledTimes(3);
  });

  it('restores the selected card and records a session once', async () => {
    const first = renderFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Start reading' }));
    await screen.findByRole('region', { name: 'Ayah 1:1' });
    fireEvent.click(screen.getByRole('button', { name: 'Next ayah' }));
    await screen.findByRole('region', { name: 'Ayah 1:2' });
    first.unmount();
    const second = renderFocus();
    await screen.findByRole('region', { name: 'Ayah 1:2' });
    expect(screen.getByText('1/10 verses · 10%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'I’m done' }));
    await screen.findByRole('heading', { name: 'Session complete' });
    expect(second.onFinish).toHaveBeenCalledTimes(1);
    expect(second.onFinish).toHaveBeenCalledWith(expect.objectContaining({ verses: ['1:1', '1:2'], pages: [1] }));
    await waitFor(() => expect(localStorage.getItem('focus-test')).toBe('{"goal":{"mode":"verses","amount":10}}'));
  });
});
