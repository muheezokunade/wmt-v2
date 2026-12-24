import { describe, expect, it } from 'vitest';
import { waitFor } from './files';

describe('how long an upload may take (#830, 24 Dec)', () => {
  it('a minute for anything small, and as long as a big file needs on a slow line', () => {
    expect(waitFor()).toBe(60_000);
    expect(waitFor(300_000)).toBe(60_000);
    const tenMinutes = 1_830_000;
    // At 100 kbps up it takes 146 s, where a flat minute could never send it.
    expect(waitFor(tenMinutes)).toBeGreaterThan((tenMinutes * 8) / 100);
    expect(waitFor(tenMinutes)).toBeLessThan(5 * 60_000); // and it still ends
  });
});
