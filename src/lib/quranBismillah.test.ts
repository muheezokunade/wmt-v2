import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useBismillah } from './quranBismillah';
import type { readerContent } from './quranReader';

afterEach(() => window.localStorage.clear());
// A stand-in for the Worker's words (QURAN-TEXT-OUT: no Qur'an text in the repository).
const FROM_WORKER = 'stand-in basmalah from the Worker';

it('QURAN-TEXT-OUT: the basmalah the reader last received shows at once, with no call', () => {
  window.localStorage.setItem('wmt-reader-bismillah', FROM_WORKER);
  const load = vi.fn();
  const { result } = renderHook(() => useBismillah(load as unknown as typeof readerContent));
  expect(result.current).toBe(FROM_WORKER);
  expect(load).not.toHaveBeenCalled();
});

it('QURAN-TEXT-OUT: with none remembered, page 2 is asked for, and its basmalah is shown and remembered', async () => {
  const load = vi.fn(async () => ({ page: 2, juz: 1, verses: [], headings: [{ before: 0, text: FROM_WORKER, kind: 'bismillah' }] })) as unknown as typeof readerContent;
  const { result } = renderHook(() => useBismillah(load));
  expect(result.current).toBeNull();
  await waitFor(() => expect(result.current).toBe(FROM_WORKER));
  expect(load).toHaveBeenCalledWith('/v1/mushaf/2', expect.any(AbortSignal));
  expect(window.localStorage.getItem('wmt-reader-bismillah')).toBe(FROM_WORKER);
});

it('QURAN-TEXT-OUT: offline on a new phone, the place stays empty and nothing is written in', async () => {
  const load = vi.fn(async () => { throw new TypeError('offline'); }) as unknown as typeof readerContent;
  const { result } = renderHook(() => useBismillah(load));
  await act(async () => { await Promise.resolve(); });
  expect(result.current).toBeNull();
});
