import { act, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { OfflineBar } from './OfflineBar';

afterEach(() => vi.restoreAllMocks());

it('M-01: says when the phone is offline and what happens to ticks, and goes when the connection is back', () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const status = render(<OfflineBar />).container.querySelector('[aria-live="polite"]')!;
  expect(status.textContent).toBe('');
  online.mockReturnValue(false);
  act(() => void window.dispatchEvent(new Event('offline')));
  expect(status.textContent).toBe("You're offline. Ticks are saved on this phone and sent when you're back.");
  online.mockReturnValue(true);
  act(() => void window.dispatchEvent(new Event('online')));
  expect(status.textContent).toBe('');
});
