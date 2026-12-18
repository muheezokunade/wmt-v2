import { createHash } from 'node:crypto';
import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as auth from '../../lib/auth';
import type { GoogleIdConfig } from '../../lib/auth/googleButton';
import { renderApp } from '../../test/renderApp';

// B-17 route D: Google's own button on the sign-in page, with today's button as the fallback.
vi.mock('../../lib/auth', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/auth')>();
  return { ...real, loadGoogleScript: vi.fn(), signInWithGoogleIdToken: vi.fn(), signInWithGoogle: vi.fn() };
});

const signedOut: auth.AuthState = { status: 'signed-out', user: null };
const CLIENT = '123456789012-abcdefghij.apps.googleusercontent.com';
let configs: GoogleIdConfig[] = [];

function fakeGoogle() {
  configs = [];
  return {
    initialize: vi.fn((config: GoogleIdConfig) => { configs.push(config); }),
    renderButton: vi.fn((parent: HTMLElement) => {
      const button = document.createElement('button');
      button.textContent = 'Continue with Google (Google\'s button)';
      parent.appendChild(button);
    }),
  };
}

beforeEach(() => {
  vi.stubEnv('VITE_GOOGLE_BUTTON', 'true');
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', CLIENT);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('B-17: Google\'s own sign-in button', () => {
  it('switched off: today\'s button, and Google\'s script is never asked for', async () => {
    vi.stubEnv('VITE_GOOGLE_BUTTON', 'false');
    renderApp('/signin', { auth: signedOut });
    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeTruthy();
    expect(auth.loadGoogleScript).not.toHaveBeenCalled();
  });

  it('when Google\'s script is blocked, today\'s button stays and still works', async () => {
    vi.mocked(auth.loadGoogleScript).mockRejectedValue(new Error('google_script_blocked'));
    renderApp('/signin', { auth: signedOut });
    const fallback = await screen.findByRole('button', { name: 'Continue with Google' });
    await waitFor(() => expect(auth.loadGoogleScript).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBe(fallback);
    fallback.click();
    await waitFor(() => expect(auth.signInWithGoogle).toHaveBeenCalled());
  });

  it('shows Google\'s button in place of today\'s, with a hashed nonce, and signs in with the raw one', async () => {
    const google = fakeGoogle();
    vi.mocked(auth.loadGoogleScript).mockResolvedValue(google);
    vi.mocked(auth.signInWithGoogleIdToken).mockResolvedValue();
    renderApp('/signin', { auth: signedOut });
    expect(await screen.findByRole('button', { name: /Google's button/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull();
    expect(configs).toHaveLength(1);
    expect(configs[0]).toMatchObject({ client_id: CLIENT, ux_mode: 'popup', context: 'signin' });
    expect(configs[0]!.nonce).toMatch(/^[0-9a-f]{64}$/);

    await act(async () => { configs[0]!.callback({ credential: 'id-token-1' }); });
    expect(auth.signInWithGoogleIdToken).toHaveBeenCalledTimes(1);
    const [token, raw] = vi.mocked(auth.signInWithGoogleIdToken).mock.calls[0]!;
    expect(token).toBe('id-token-1');
    expect(createHash('sha256').update(raw).digest('hex')).toBe(configs[0]!.nonce);
  });

  it('a failed attempt says so and arms a new nonce for the next one', async () => {
    const google = fakeGoogle();
    vi.mocked(auth.loadGoogleScript).mockResolvedValue(google);
    vi.mocked(auth.signInWithGoogleIdToken).mockRejectedValue(new auth.SignInError('network', 'offline'));
    renderApp('/signin', { auth: signedOut });
    await screen.findByRole('button', { name: /Google's button/ });
    await act(async () => { configs[0]!.callback({ credential: 'id-token-1' }); });
    expect(await screen.findByRole('alert')).toBeTruthy();
    await waitFor(() => expect(configs).toHaveLength(2));
    expect(configs[1]!.nonce).not.toBe(configs[0]!.nonce);
    expect(await screen.findByRole('button', { name: /Google's button/ })).toBeTruthy();
  });
});
