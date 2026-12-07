import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { juzAt, revisionBank } from '../../lib/quran';
import { QuranPersonal } from './Personal';

afterEach(cleanup);

describe('Qur’an practice', () => {
  it('uses the Medina page boundaries and separates recent from older revision', () => {
    expect(juzAt(120)).toBe(6);
    expect(juzAt(121)).toBe(7);
    const log = { day: '2026-11-10', units: 4, unit: 'ayat', portion: 'Al-Mulk 1–4', firmness: 2 };
    const portions = revisionBank([
      { ...log, id: 'old', revises: null },
      { ...log, id: 'still-old', revises: null },
      { ...log, id: 'revision', day: '2026-12-01', revises: 'old', firmness: 4 },
    ], '2026-12-03');
    expect(portions.recent.map(({ id, lastFirmness }) => [id, lastFirmness])).toEqual([['old', 4]]);
    expect(portions.recent[0]?.due).toBe('2026-12-04');
    expect(portions.older.map(({ id }) => id)).toEqual(['still-old']);
  });

  it('opens the in-app reader and submits the manual daily total', async () => {
    const user = userEvent.setup();
    const save = vi.fn(async () => undefined);
    render(<MemoryRouter><QuranPersonal save={save} revisionTo="/grow/quran/revision" progress={{
      today: '2026-12-03', start_page: 120, page: 134, month_pages: 14, monthly_goal: 60, today_pages: 2,
      focus: 'Al-Mulk', unit: 'ayat', target: 30, memorised: 12, streak: 4,
    }} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: /Open Mushaf/ }).getAttribute('href')).toBe('/grow/quran/read');
    expect(screen.getByText(/4-day practice streak/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Log today’s pages' }));
    const pages = screen.getByLabelText('Pages read today');
    await user.clear(pages);
    await user.type(pages, '5');
    await user.click(screen.getByRole('button', { name: 'Save pages' }));
    expect(save).toHaveBeenCalledWith('log_quran_pages', { p_pages: 5 });
  });
});

it('shows the exact place and lists bookmarked ayat on Grow', () => {
  render(<MemoryRouter><QuranPersonal save={async () => undefined} revisionTo="/grow/quran/revision" progress={{
    today: '2026-12-03', start_page: 1, page: 11, month_pages: 10, monthly_goal: 60, today_pages: 0,
    focus: '', unit: 'ayat', target: 30, memorised: 0, streak: 0,
  }} place={{ reader_page: 11, reader_ayah: '2:71', reader_bookmarks: { '2:255': 42, '2:71': 11 } }} /></MemoryRouter>);
  expect(screen.getByRole('link', { name: 'Continue from 2:71' }).getAttribute('href')).toBe('/grow/quran/read');
  expect(screen.getByRole('link', { name: 'Ayah 2:255 · Page 42' }).getAttribute('href'))
    .toBe('/grow/quran/read?bookmark=2%3A255');
});
