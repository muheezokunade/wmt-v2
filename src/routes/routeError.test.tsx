import { cleanup, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isChunkError, reloadOnceForNewVersion } from '../lib/newVersion';
import { signedInHere } from '../lib/auth/storage';
import { RouteError } from './RouteError';

vi.mock('../lib/auth/storage', async (real) => ({ ...(await real<object>()), signedInHere: vi.fn(() => false) }));

function Crash(): never {
  throw new Error('Cannot read properties of undefined');
}

function show(element: JSX.Element, path = '/crash') {
  const router = createMemoryRouter([{ path: '/crash', element, errorElement: <RouteError /> }], { initialEntries: [path] });
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(signedInHere).mockReturnValue(false);
  sessionStorage.clear();
});

describe('the error screen (Reviewer, 12 Dec)', () => {
  it('says a crash is a crash, offers Try again, and logs it', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    show(<Crash />);
    expect(screen.getByRole('heading', { name: 'Sorry, something went wrong' })).toBeTruthy();
    expect(screen.queryByText('Page not found')).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    // N-144: a visitor gets home and the contact page; the raw message waits behind "Show details".
    expect(screen.getByRole('link', { name: 'Back to home' }).getAttribute('href')).toBe('/');
    expect(screen.getByRole('link', { name: 'tell us' }).getAttribute('href')).toBe('/contact');
    expect(screen.getByText('Cannot read properties of undefined').closest('details')?.open).toBe(false);
    expect(log.mock.calls.some((c) => c[0] === 'WMT: this screen crashed')).toBe(true);
  });

  it('N-144, N-15: offers a signed-in member Today', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(signedInHere).mockReturnValue(true);
    show(<Crash />);
    const main = within(screen.getByRole('main'));
    expect(main.getByRole('link', { name: 'Open Today' }).getAttribute('href')).toBe('/today');
    cleanup();
    show(<p>never</p>, '/nowhere');
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Open Today' })).toBeTruthy();
  });

  it('still shows Page not found for an address that isn’t there', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    show(<p>never</p>, '/nowhere');
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeTruthy();
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/');
    expect(screen.queryByText('404')).toBeNull();
  });

  it('knows a screen whose code is gone after a deploy, in each browser', () => {
    expect(isChunkError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/FamilySpace-abc.js'))).toBe(true);
    expect(isChunkError(new TypeError('error loading dynamically imported module'))).toBe(true);
    expect(isChunkError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkError(new TypeError('Failed to fetch'))).toBe(false);
  });

  it('reloads once for the new version, not again within a minute', () => {
    const reload = vi.fn();
    expect(reloadOnceForNewVersion(sessionStorage, reload)).toBe(true);
    expect(reloadOnceForNewVersion(sessionStorage, reload)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
