import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GOOGLE_SCRIPT, googleClientId, loadGoogleScript, makeNonce, resetGoogleScript, type GoogleId } from './googleButton';

const CLIENT = '123456789012-abcdefghij.apps.googleusercontent.com';

afterEach(() => {
  resetGoogleScript();
  delete (window as { google?: unknown }).google;
  document.head.querySelectorAll(`script[src="${GOOGLE_SCRIPT}"]`).forEach((s) => s.remove());
  vi.useRealTimers();
});

describe('B-17: the switch', () => {
  it('is off unless the build says true and has a Google web client ID', () => {
    expect(googleClientId({})).toBeNull();
    expect(googleClientId({ VITE_GOOGLE_CLIENT_ID: CLIENT })).toBeNull();
    expect(googleClientId({ VITE_GOOGLE_BUTTON: 'true' })).toBeNull();
    expect(googleClientId({ VITE_GOOGLE_BUTTON: 'TRUE', VITE_GOOGLE_CLIENT_ID: CLIENT })).toBeNull();
    expect(googleClientId({ VITE_GOOGLE_BUTTON: 'true', VITE_GOOGLE_CLIENT_ID: 'not-a-client' })).toBeNull();
    expect(googleClientId({ VITE_GOOGLE_BUTTON: 'true', VITE_GOOGLE_CLIENT_ID: ` ${CLIENT} ` })).toBe(CLIENT);
  });

  it('is off in this test build (no VITE_GOOGLE_BUTTON)', () => {
    expect(googleClientId()).toBeNull();
  });
});

describe('B-17: the nonce', () => {
  it('gives Google the SHA-256 of the raw value, in hex, and Supabase the raw value', async () => {
    const { raw, hashed } = await makeNonce();
    expect(raw).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashed).toBe(createHash('sha256').update(raw).digest('hex'));
  });

  it('is new for every attempt', async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20; i += 1) seen.add((await makeNonce()).raw);
    expect(seen.size).toBe(20);
  });
});

describe('B-17: Google\'s script', () => {
  const stub: GoogleId = { initialize: vi.fn(), renderButton: vi.fn() };

  it('resolves once Google\'s script has loaded and set up google.accounts.id', async () => {
    const loading = loadGoogleScript(5000);
    const script = document.head.querySelector<HTMLScriptElement>(`script[src="${GOOGLE_SCRIPT}"]`);
    expect(script?.async).toBe(true);
    (window as { google?: unknown }).google = { accounts: { id: stub } };
    script?.onload?.(new Event('load'));
    await expect(loading).resolves.toBe(stub);
  });

  it('falls back when the script is blocked', async () => {
    const loading = loadGoogleScript(5000);
    document.head.querySelector<HTMLScriptElement>(`script[src="${GOOGLE_SCRIPT}"]`)?.onerror?.(new Event('error'));
    await expect(loading).rejects.toThrow('google_script_blocked');
    expect(document.head.querySelector(`script[src="${GOOGLE_SCRIPT}"]`)).toBeNull();
  });

  it('falls back when it loads but gives nothing to use', async () => {
    const loading = loadGoogleScript(5000);
    document.head.querySelector<HTMLScriptElement>(`script[src="${GOOGLE_SCRIPT}"]`)?.onload?.(new Event('load'));
    await expect(loading).rejects.toThrow('google_script_empty');
  });

  it('falls back when it\'s too slow, and a later visit tries again', async () => {
    vi.useFakeTimers();
    const loading = loadGoogleScript(6000);
    vi.advanceTimersByTime(6000);
    await expect(loading).rejects.toThrow('google_script_timeout');
    vi.useRealTimers();
    const again = loadGoogleScript(5000);
    expect(document.head.querySelectorAll(`script[src="${GOOGLE_SCRIPT}"]`)).toHaveLength(1);
    (window as { google?: unknown }).google = { accounts: { id: stub } };
    document.head.querySelector<HTMLScriptElement>(`script[src="${GOOGLE_SCRIPT}"]`)?.onload?.(new Event('load'));
    await expect(again).resolves.toBe(stub);
  });
});
