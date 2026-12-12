import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import type { readerContent } from '../../lib/quranReader';
import { Memorise } from './Memorise';

afterEach(cleanup);

it('keeps unrevealed words out of the page and resets practice when switching method', async () => {
  const load: typeof readerContent = async <T,>() => ({
    page: 1, juz: 1, verses: [{ key: '1:1', text: 'بِسْمِ ٱللَّهِ', audio: null }],
  }) as T;
  const user = userEvent.setup();
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <Memorise initialPage={1} backTo="/grow/quran" load={load} />
  </MemoryRouter></QueryClientProvider>);
  await user.click(await screen.findByRole('button', { name: 'Reveal ayah 1:1' }));
  expect(screen.getByText('بِسْمِ ٱللَّهِ')).toBeTruthy();
  await user.click(screen.getByRole('tab', { name: 'By word' }));
  expect(screen.queryByText('بِسْمِ ٱللَّهِ')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Reveal word 1 of ayah 1:1' }));
  expect(screen.getByText('بِسْمِ')).toBeTruthy();
  expect(screen.queryByText('ٱللَّهِ')).toBeNull();
});
