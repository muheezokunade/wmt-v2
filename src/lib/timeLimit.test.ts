import { afterEach, describe, expect, it, vi } from 'vitest';
import { timeLimit } from './timeLimit';

// TEN-MINUTES: an older phone without AbortSignal.timeout still sends, and still gives up in time.
describe('timeLimit', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('uses the browser’s own where it has one', () => {
    const own = vi.spyOn(AbortSignal, 'timeout');
    timeLimit(1000);
    expect(own).toHaveBeenCalledWith(1000);
  });

  it('without it, a timer gives up at the same moment and nothing throws', () => {
    vi.useFakeTimers();
    const real = AbortSignal.timeout;
    Object.defineProperty(AbortSignal, 'timeout', { value: undefined, configurable: true });
    try {
      const signal = timeLimit(20_000);
      vi.advanceTimersByTime(19_999);
      expect(signal.aborted).toBe(false);
      vi.advanceTimersByTime(1);
      expect(signal.aborted).toBe(true);
      expect((signal.reason as DOMException).name).toBe('TimeoutError');
    } finally {
      Object.defineProperty(AbortSignal, 'timeout', { value: real, configurable: true });
    }
  });
});
