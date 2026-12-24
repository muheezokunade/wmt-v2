import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import * as quran from '../../lib/quran';
import { QuranPersonal } from './Personal';

// #712 (Reviewer): Last 7 days never disappears without a word when it can't load.
vi.mock('../../lib/quran', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/quran')>();
  return { ...real, useReadingWeek: vi.fn() };
});

describe('Qur’an home: Last 7 days', () => {
  it('says so when it can’t load, with Try again', async () => {
    const refetch = vi.fn();
    vi.mocked(quran.useReadingWeek).mockReturnValue({ data: undefined, isError: true, isFetching: false, refetch } as never);
    render(<MemoryRouter><QuranPersonal save={vi.fn()} revisionTo="/r" space="s" user="u" progress={{
      today: '2026-12-03', start_page: 1, page: 1, month_pages: 0, monthly_goal: 60, today_pages: 0,
      focus: '', unit: 'ayat', target: 30, memorised: 0, streak: 0,
    }} /></MemoryRouter>);
    expect(screen.getByRole('alert').textContent).toBe('We couldn’t load your last 7 days. Check your connection and try again.');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalled();
  });

  it('says so with no connection too, while the read waits', () => {
    vi.mocked(quran.useReadingWeek).mockReturnValue({ data: undefined, isError: false, fetchStatus: 'paused', isFetching: false, refetch: vi.fn() } as never);
    render(<MemoryRouter><QuranPersonal save={vi.fn()} revisionTo="/r" space="s" user="u" progress={{
      today: '2026-12-03', start_page: 1, page: 1, month_pages: 0, monthly_goal: 60, today_pages: 0,
      focus: '', unit: 'ayat', target: 30, memorised: 0, streak: 0,
    }} /></MemoryRouter>);
    expect(screen.getByRole('alert').textContent).toBe('We couldn’t load your last 7 days. Check your connection and try again.');
  });
});
