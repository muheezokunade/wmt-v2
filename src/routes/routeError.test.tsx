import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isChunkError } from '../lib/newVersion';
import { signedInHere } from '../lib/auth/storage';
import { askServer, openAfresh } from '../lib/reload';
import { routes } from '../app/routes';
import { RouteError } from './RouteError';

vi.mock('../lib/auth/storage', async (real) => ({ ...(await real<object>()), signedInHere: vi.fn(() => false) }));

vi.mock('../lib/reload', async (real) => ({ ...(await real<object>()), askServer: vi.fn(), openAfresh: vi.fn() }));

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

  // SAFARI-IMPORT (Sentry WMT-V2-APP-D): the family page crashed on a stored file that came empty.
  it('a broken stored file: "This page didn’t load", and Try again opens it from WMT itself, never by itself', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = (): never => { throw new SyntaxError("Importing binding name 't' is not found."); };
    vi.mocked(askServer).mockResolvedValue('same');
    vi.mocked(openAfresh).mockResolvedValue(true);
    show(<Broken />);
    expect(screen.getByRole('heading', { name: 'This page didn’t load' })).toBeTruthy();
    expect(screen.queryByText(/Sorry, something went wrong/)).toBeNull();
    expect(openAfresh).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(openAfresh).toHaveBeenLastCalledWith(undefined, undefined, true));
  });

  // #27, 23 Dec: on a dead line the app reloaded itself into the browser's error page, and spoke of a new version.
  it('a screen that did not come: her line or a new version, and it never reloads by itself', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Gone = (): never => { throw new TypeError('Failed to fetch dynamically imported module: https://x/assets/Goals-abc.js'); };
    vi.mocked(askServer).mockResolvedValue('none');
    vi.mocked(openAfresh).mockResolvedValue(false);
    show(<Gone />);
    expect(screen.getByRole('heading', { name: 'This page didn’t load' })).toBeTruthy();
    await waitFor(() => expect(document.title).toContain('This page didn’t load'));
    expect(screen.queryByText(/Something went wrong/)).toBeNull();
    expect(await screen.findByText('Check your internet and try again.')).toBeTruthy();
    await waitFor(() => expect(askServer).toHaveBeenCalled());
    expect(screen.queryByText(/new version/)).toBeNull();
    expect(openAfresh).not.toHaveBeenCalled();
    // Her tap, still with no line: it stays and says so. The link beside it does the same.
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No connection. Check your internet and try again.')).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: 'Back to home' }));
    await waitFor(() => expect(openAfresh).toHaveBeenLastCalledWith('/'));
    await screen.findByRole('button', { name: 'Try again' });
    cleanup();
    vi.mocked(askServer).mockResolvedValue('new');
    show(<Gone />);
    expect(await screen.findByText('Tap Try again to open the new version.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'WMT has been updated' })).toBeTruthy();
  });

  it('every page has it, join and sign-in too', () => {
    expect(routes.filter((r) => !r.errorElement).map((r) => r.path)).toEqual([]);
  });
});
