import { describe, expect, it } from 'vitest';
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
