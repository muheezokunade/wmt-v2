import type { ReactElement } from 'react';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isChunkError, reloadOnceForNewVersion } from '../lib/newVersion';
import { RouteError } from './RouteError';

function Crash(): never {
  throw new Error('Cannot read properties of undefined');
}

function show(element: ReactElement, path = '/crash') {
  const router = createMemoryRouter([{ path: '/crash', element, errorElement: <RouteError /> }], { initialEntries: [path] });
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe('the error screen (Reviewer, 12 Dec)', () => {
  it('says a crash is a crash, offers Try again, and logs it', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    show(<Crash />);
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeTruthy();
    expect(screen.queryByText('Page not found')).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.getByText(/Details: Cannot read properties of undefined/)).toBeTruthy();
    expect(log.mock.calls.some((c) => c[0] === 'WMT: this screen crashed')).toBe(true);
  });

  it('still shows Page not found for an address that isn’t there', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    show(<p>never</p>, '/nowhere');
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeTruthy();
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
