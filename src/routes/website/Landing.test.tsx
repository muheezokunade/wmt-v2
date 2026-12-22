import { render, screen, fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Landing } from './Landing';

vi.mock('react-router-dom', () => {
  throw new Error('The first visit must not load the member router');
});

it('offers native links and a dismissible menu without a router', () => {
  render(<Landing />);
  fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
  const menu = screen.getByRole('dialog');
  expect(menu.querySelector('a[href="/signin"]')).toBeTruthy();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
});

// EVENTS (#27, Reviewer 20 Dec): the first scene's second button is the next open event, or nothing.
it('EVENTS: the home page shows the next open event, and no second button when none is open', async () => {
  const upcoming = await import('../../lib/publicEvents');
  const spy = vi.spyOn(upcoming, 'useUpcoming').mockReturnValue([{ key: 'pre-ramadan-2027', title: 'Pre-Ramadan webinar', subline: '', starts_at: '2027-02-06T19:00:00Z', ends_at: '2027-02-06T20:00:00Z' }]);
  const { unmount } = render(<Landing />);
  expect(screen.getByRole('link', { name: 'Pre-Ramadan webinar' }).getAttribute('href')).toBe('/events/pre-ramadan-2027');
  expect(screen.getByRole('link', { name: 'Join WMT' }).getAttribute('href')).toBe('/join/2027');
  unmount();
  spy.mockReturnValue([]);
  render(<Landing />);
  const first = screen.getAllByRole('region')[0]!;
  expect(first.querySelectorAll('a[href^="/events/"]').length).toBe(0);
  spy.mockRestore();
});

// 21 Dec (a member): signed in on this device, the header offers Today, not Join and Sign in.
it('a member signed in on this device sees Open Today instead of Join and Sign in', () => {
  localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r' }));
  try {
    render(<Landing />);
    const header = screen.getByRole('banner');
    expect(header.querySelector('a[href="/today"]')?.textContent).toBe('Open Today');
    expect(header.querySelector('a[href="/signin"]')).toBeNull();
    expect(header.querySelector('a[href="/join/2027"]')).toBeNull();
  } finally {
    localStorage.removeItem('wmt-auth');
  }
});

// N-25 (UX Auditor): signed in, no scene asks to join and the price line is gone.
it('a member signed in on this device is never asked to join, and sees no price', () => {
  localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r' }));
  try {
    render(<Landing />);
    const main = screen.getByRole('main');
    expect(main.querySelector('a[href="/join/2027"]')).toBeNull();
    expect(screen.queryByText(/₦5,000 a month/)).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Open Today' }).some((a) => main.contains(a))).toBe(true);
    expect(screen.getByRole('link', { name: 'See your family' }).getAttribute('href')).toBe('/community/family');
    expect(screen.getByRole('link', { name: 'See your belt' }).getAttribute('href')).toBe('/you');
  } finally {
    localStorage.removeItem('wmt-auth');
  }
});
