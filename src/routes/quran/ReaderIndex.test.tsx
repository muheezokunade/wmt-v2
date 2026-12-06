import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import { ReaderIndex } from './ReaderIndex';

afterEach(cleanup);

it('filters surahs and keeps the Today return path in destinations', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter><ReaderIndex readerTo="/grow/quran/read" from="today" /></MemoryRouter>);
  await user.type(screen.getByRole('searchbox', { name: 'Find a surah' }), 'baqarah');
  expect(screen.getByRole('link', { name: '2. Al-Baqarah' }).getAttribute('href'))
    .toBe('/grow/quran/read?page=2&from=today');
  expect(screen.queryByRole('link', { name: '1. Al-Fatihah' })).toBeNull();
});
