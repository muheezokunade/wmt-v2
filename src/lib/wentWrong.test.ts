import { afterEach, expect, it, vi } from 'vitest';
import { graceMessage } from './grace';
import { missMessage } from './missed';
import { onboardingMessage } from './onboarding';
import { wentWrong } from './wentWrong';

afterEach(() => vi.restoreAllMocks());

it('says whose side it was: her line, or ours', () => {
  const line = 'No connection. Check your internet and try again.';
  const ours = 'Something went wrong on our side. Please try again.';
  for (const words of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.', 'TypeError: Failed to fetch']) {
    expect(wentWrong(new TypeError(words))).toBe(line);
    expect(wentWrong({ message: words })).toBe(line);
  }
  for (const say of [onboardingMessage, graceMessage, missMessage]) {
    expect(say(new Error('Failed to fetch'))).toBe(line);
    expect(say(new Error('canceling statement due to statement timeout'))).toBe(ours);
  }
  expect(wentWrong(null)).toBe(ours);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  expect(wentWrong(new Error('boom'))).toBe(line);
});
