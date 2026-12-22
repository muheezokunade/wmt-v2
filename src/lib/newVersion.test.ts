import { describe, expect, it } from 'vitest';

describe('CSS that went with a deploy', () => {
  it("treats Vite's 'Unable to preload CSS' as a new version and reloads on vite:preloadError", async () => {
    const { isChunkError, watchPreloadErrors } = await import('./newVersion');
    expect(isChunkError(new Error('Unable to preload CSS for /assets/Today-abc123.css'))).toBe(true);
    document.body.innerHTML = '<div id="root"><p>A screen</p></div>';
    let reloaded = 0;
    watchPreloadErrors(window, () => { reloaded += 1; return true; });
    const event = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(event);
    expect(reloaded).toBe(1);
    expect(event.defaultPrevented).toBe(true);
    // BOOT-RECOVERY: before the first screen it fails instead, and index.html decides.
    document.body.innerHTML = '<div id="root"><a href="#root">Skip to content</a></div>';
    const early = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(early);
    expect(reloaded).toBe(1);
    expect(early.defaultPrevented).toBe(false);
  });
});

describe("Safari's words for a missing screen file", () => {
  it("treats \"'text/html' is not a valid JavaScript MIME type\" as a new version (Sentry, 21 Dec)", async () => {
    const { isChunkError } = await import('./newVersion');
    expect(isChunkError(new TypeError("'text/html' is not a valid JavaScript MIME type."))).toBe(true);
  });
});
