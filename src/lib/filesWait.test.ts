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

  // TEN-MINUTES (Reviewer, #830): an iPhone's MP4 recorded at 64 kbit/s is about 4.8 MB, at 128 kbit/s 9.6 MB. Both get the time an
  // 80 kbit/s line up needs to send them (the wait assumes 8 KB a second, about 65 kbit/s).
  it('an iPhone\'s 10 minutes recorded at 64 or 128 kbit/s gets the time a slow line needs', () => {
    for (const bytes of [4_800_000, 9_600_000]) expect(waitFor(bytes)).toBeGreaterThan(((bytes * 8) / 80_000) * 1000);
  });
});
