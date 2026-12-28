// QURAN-WALK 5: a preview names the tab its page stands for; in the app the tab follows the path, as before.
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import { BottomNav } from './BottomNav';

afterEach(cleanup);
const current = () => screen.getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.textContent);

it('in the app, the tab follows the path (the recitation check is under Grow)', () => {
  render(<MemoryRouter initialEntries={['/grow/quran/check']}><BottomNav /></MemoryRouter>);
  expect(current()).toEqual(['Grow']);
});

it('a preview page outside the tabs marks the tab it names', () => {
  render(<MemoryRouter initialEntries={['/dev/quran/check']}><BottomNav at="/grow" /></MemoryRouter>);
  expect(current()).toEqual(['Grow']);
});
