import { describe, expect, it } from 'vitest';
import { errorWord, isStagingPreview, isStagingWorker } from './turnstile-join-proof.mjs';

describe('TURNSTILE-JOIN proof: staging only', () => {
  it('runs only against a staging pull request preview', () => {
    expect(isStagingPreview('https://c5-sunday.wmt-v2.pages.dev')).toBe(true);
    for (const url of ['https://wmt-v2.pages.dev', 'https://app.wemovetomorrow.com', 'https://wemovetomorrow.com', 'https://x.wmt-v2.pages.dev/join', 'http://c5.wmt-v2.pages.dev']) expect(isStagingPreview(url), url).toBe(false);
  });
  it('asks only the staging registration Worker', () => {
    expect(isStagingWorker('https://wmt-registration-staging.abc.workers.dev')).toBe(true);
    expect(isStagingWorker('https://wmt-registration-production.abc.workers.dev')).toBe(false);
    expect(isStagingWorker('')).toBe(false);
  });
  it('prints only a fixed error word', () => {
    expect(errorWord({ error: 'robot_check' })).toBe('robot_check');
    expect(errorWord({ error: 'a@b.c <x>' })).toBe('abcx');
    expect(errorWord(null)).toBe('');
  });
});
