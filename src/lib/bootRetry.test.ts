import { describe, expect, it, vi } from 'vitest';
import { nextBootRetry } from './newVersion';

// 21 Dec: after a deploy, boot keeps trying a few times, seconds apart, instead of stopping at one reload.
function store(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, get length() { return m.size; } };
}

describe('boot retries after a new version', () => {
  it('waits longer each time, stops after four in two minutes, and starts again later', () => {
    const s = store();
    const t = 1_000_000;
    expect([0, 1, 2, 3].map((i) => nextBootRetry(s, t + i * 1000))).toEqual([3_000, 5_000, 8_000, 12_000]);
    expect(nextBootRetry(s, t + 5_000)).toBeNull();
    expect(nextBootRetry(s, t + 200_000)).toBe(3_000);
  });
});

describe('CSS that went with a deploy', () => {
  it("treats Vite's 'Unable to preload CSS' as a new version and reloads on vite:preloadError", async () => {
    const { isChunkError, watchPreloadErrors } = await import('./newVersion');
    expect(isChunkError(new Error('Unable to preload CSS for /assets/Today-abc123.css'))).toBe(true);
    let reloaded = 0;
    watchPreloadErrors(window, () => { reloaded += 1; return true; });
    const event = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(event);
    expect(reloaded).toBe(1);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe('offline is not a new version', () => {
  it('does not reload while the phone is offline', async () => {
    const { reloadOnceForNewVersion } = await import('./newVersion');
    const spy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    let reloaded = 0;
    expect(reloadOnceForNewVersion(sessionStorage, () => { reloaded += 1; })).toBe(false);
    expect(reloaded).toBe(0);
    spy.mockRestore();
  });
});

describe("Safari's words for a missing screen file", () => {
  it("treats \"'text/html' is not a valid JavaScript MIME type\" as a new version (Sentry, 21 Dec)", async () => {
    const { isChunkError } = await import('./newVersion');
    expect(isChunkError(new TypeError("'text/html' is not a valid JavaScript MIME type."))).toBe(true);
  });
});
