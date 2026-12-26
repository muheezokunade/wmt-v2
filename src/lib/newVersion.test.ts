import { describe, expect, it } from 'vitest';

describe('CSS that went with a deploy', () => {
  it("treats Vite's 'Unable to preload CSS' as a screen that didn't come", async () => {
    const { isChunkError } = await import('./newVersion');
    expect(isChunkError(new Error('Unable to preload CSS for /assets/Today-abc123.css'))).toBe(true);
  });
});

describe("Safari's words for a missing screen file", () => {
  it("treats \"'text/html' is not a valid JavaScript MIME type\" as a new version (Sentry, 21 Dec)", async () => {
    const { isChunkError } = await import('./newVersion');
    expect(isChunkError(new TypeError("'text/html' is not a valid JavaScript MIME type."))).toBe(true);
  });
});

describe('SAFARI-IMPORT: a stored file that came empty or cut short (Sentry WMT-V2-APP-D)', () => {
  it('knows each browser’s words, and counts it as a page that didn’t load', async () => {
    const { isBrokenCopy, isChunkError } = await import('./newVersion');
    for (const message of [
      "Importing binding name 't' is not found.", // WebKit (Safari, and Chrome on an iPhone)
      "The requested module './FamilyStrip-VsJIoWfg.js' does not provide an export named 'r'", // Chrome
      'import not found: t', // Firefox
    ]) {
      expect(isBrokenCopy(new SyntaxError(message))).toBe(true);
      expect(isChunkError(new SyntaxError(message))).toBe(true);
    }
    expect(isBrokenCopy(new TypeError('Failed to fetch dynamically imported module: /assets/x.js'))).toBe(false);
    expect(isBrokenCopy(new Error('Cannot read properties of undefined'))).toBe(false);
  });
});
