import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

const logs = [
  { id: 'a', day: '2027-01-05', portion: 'Al-Mulk', units: 30, unit: 'ayat', firmness: 3, revises: null, first_ayah: '67:1', last_ayah: '67:30' },
  { id: 'b', day: '2027-01-06', portion: 'Al-Mulk again', units: 30, unit: 'ayat', firmness: 3, revises: null, first_ayah: '67:1', last_ayah: '67:30' },
  { id: 'c', day: '2027-01-07', portion: 'Al-Qalam start', units: 10, unit: 'ayat', firmness: 3, revises: null, first_ayah: '68:1', last_ayah: '68:10' },
  { id: 'd', day: '2027-01-08', portion: 'The first half', units: 5, unit: 'pages', firmness: 3, revises: null },
];
vi.mock('../../lib/quran', async (real) => ({ ...(await real<object>()), useQuran: () => ({ data: { logs }, isPending: false, isError: false, status: 'success' }) }));
const { MemorisedPage } = await import('./Places');

afterEach(cleanup);

it('MEMORISE-PLACES: the page says how it counts, lists by surah and by juz, and keeps unplaced portions in sight', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter><MemorisedPage /></MemoryRouter>);
  expect(screen.getByText('Counted once, from the portions you’ve placed.')).toBeTruthy();
  expect(document.querySelector('[data-memorised-page] strong')?.textContent).toBe('40');
  expect(screen.getByText('Al-Mulk: all 30')).toBeTruthy();
  expect(screen.getByText('Al-Qalam: 10 of 52')).toBeTruthy();
  expect(screen.getByRole('link', { name: /1 portion without a place/ })).toBeTruthy();
  await user.click(screen.getByRole('radio', { name: 'By juz' }));
  expect(screen.getByText('Juz 29: 40 of 431')).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/%|badge|coins|share/i);
});
