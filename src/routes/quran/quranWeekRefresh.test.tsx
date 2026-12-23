import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import * as quran from '../../lib/quran';
import { Quran } from './Quran';

// #712 (Reviewer): Last 7 days refreshes when pages are logged, as the number at the top does.
const week = vi.fn<() => Promise<Array<{ day: string; pages: number }>>>();
vi.mock('../../lib/quran', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/quran')>();
  return {
    ...real,
    writeQuran: vi.fn().mockResolvedValue(undefined),
    useQuran: () => ({
      space: 's', user: 'u', isPending: false, isError: false, fetchStatus: 'idle', refetch: vi.fn(),
      data: {
        progress: { today: '2026-12-03', start_page: 1, page: 1, month_pages: 0, monthly_goal: 60, today_pages: 0, focus: '', unit: 'ayat', target: 30, memorised: 0, streak: 0 },
        logs: [], circles: [],
      },
    }),
    useQuranCircle: () => ({ data: undefined, isPending: false, isError: false, fetchStatus: 'idle', refetch: vi.fn() }),
    useReadingWeek: (space: string, user: string, today: string) =>
      useQuery({ queryKey: real.readingWeekKey(space, user, today), queryFn: () => week() }),
  };
});
vi.mock('../../lib/quranReaderPlace', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/quranReaderPlace')>()),
  useReaderPlace: () => ({ data: undefined }),
}));
vi.mock('../../lib/quranAyah', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/quranAyah')>()),
  useRevisionAyahs: () => ({ data: undefined }),
}));
vi.mock('../../lib/shareCards', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/shareCards')>()),
  useMyShareCards: () => ({ khatm: null }),
}));

const days = (today: number) => ['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'].map((day, i) => ({ day, pages: i === 6 ? today : 0 }));

describe('Qur’an home: Last 7 days', () => {
  it('shows today’s pages as soon as they’re logged', async () => {
    const user = userEvent.setup();
    week.mockResolvedValueOnce(days(0)).mockResolvedValue(days(5));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><Quran /></MemoryRouter></QueryClientProvider>);
    const card = await screen.findByRole('region', { name: 'Last 7 days' });
    expect(within(card).getByLabelText('Today: none')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Log pages read elsewhere' }));
    await user.type(screen.getByLabelText('Pages read today'), '5');
    await user.click(screen.getByRole('button', { name: 'Save pages' }));
    expect(await within(screen.getByRole('region', { name: 'Last 7 days' })).findByLabelText('Today: 5 pages')).toBeTruthy();
    expect(quran.writeQuran).toHaveBeenCalledWith('log_quran_pages', { p_pages: 5, p_space: 's' });
  });
});
