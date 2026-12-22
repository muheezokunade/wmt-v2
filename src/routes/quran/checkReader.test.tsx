// The Mushaf as its route opens it, over a pretend server: a checker's own reading place, and a revision that can't be counted yet.
import { screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { renderApp } from '../../test/renderApp';

const server = vi.hoisted(() => ({ calls: [] as string[], failing: new Set<string>() }));

const progress = { today: '2026-12-22', start_page: 1, page: 11, month_pages: 10, monthly_goal: 60, today_pages: 0,
  focus: '', unit: 'ayat', target: 30, memorised: 0, streak: 0 };

vi.mock('../../lib/quran', async (original) => {
  const real = await original<typeof import('../../lib/quran')>();
  const { useQuery } = await import('@tanstack/react-query');
  return {
    ...real,
    useQuran: () => ({ space: 'sp', user: 'me', isPending: false, refetch: vi.fn(), data: { progress, logs: [],
      circles: [{ id: 'c', name: 'Circle', goal: '', status: 'active', role: 'checker' }] } }),
    useQuranCircle: () => useQuery({ queryKey: ['test-circle'], retry: false, queryFn: async () => {
      if (server.failing.has('circle')) throw new Error('offline');
      return { members: [], checks: [], meetings: [], notes: [] };
    } }),
    writeQuran: async (name: string) => {
      server.calls.push(name);
      return { progress, action: null, actions: [] };
    },
  };
});
vi.mock('../../lib/quranAyah', async (original) => ({ ...(await original<object>()),
  useRevisionAyahs: () => ({ data: [], isPending: false, refetch: vi.fn() }) }));
vi.mock('../../lib/quranReaderPlace', async (original) => ({ ...(await original<object>()),
  useReaderPlace: () => ({ data: { reader_page: 11, reader_ayah: null, reader_bookmarks: {} }, isPending: false, refetch: vi.fn() }) }));
vi.mock('../../lib/quranReader', async (original) => ({ ...(await original<object>()),
  readerContent: async (path: string) => {
    if (!path.startsWith('/v1/mushaf/')) return [];
    const page = Number(/\/(\d+)/.exec(path.slice(10))![1]);
    return { page, juz: 29, verses: [{ key: '67:10', text: 'نص', audio: null }] };
  } }));

beforeEach(() => { server.calls.length = 0; server.failing.clear(); });
const placeSaves = () => server.calls.filter((name) => name === 'save_quran_reader_place');

it('following a recitation leaves the checker’s own place alone, and Back returns to the check', async () => {
  const { router } = renderApp('/grow/quran/read?page=563&from=check&circle=c');
  (await screen.findByRole('button', { name: 'Back' }, { timeout: 5000 }));
  await waitFor(() => expect(screen.getAllByText(/Page 563/).length).toBeGreaterThan(0));
  await new Promise((done) => setTimeout(done, 50));
  expect(placeSaves()).toEqual([]);
  screen.getByRole('button', { name: 'Back' }).click();
  await waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe('/grow/quran/check?circle=c'));
});

it('opening the same page any other way still remembers it', async () => {
  renderApp('/grow/quran/read?page=563');
  await waitFor(() => expect(placeSaves()).toHaveLength(1), { timeout: 5000 });
});

it('when the circle’s checks don’t load, Revision says so and counts nothing', async () => {
  server.failing.add('circle');
  renderApp('/grow/quran/revision?circle=c');
  expect(await screen.findByText(/We couldn't load your revision/, undefined, { timeout: 5000 })).toBeTruthy();
  expect(screen.queryByText(/Nothing to revise yet|Nothing due today/)).toBeNull();
});
