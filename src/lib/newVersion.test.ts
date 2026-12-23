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
