import { describe, expect, it } from 'vitest';
import { isMonitoringOn, withoutQuery } from './monitoring';

describe('error reporting (F-08)', () => {
  it('never reports query strings or hashes, where sign-in codes and tokens can be', () => {
    expect(withoutQuery('https://wmt-v2.pages.dev/auth/callback?code=abc123')).toBe('https://wmt-v2.pages.dev/auth/callback');
    expect(withoutQuery('https://x.test/today#access_token=secret')).toBe('https://x.test/today');
    expect(withoutQuery('/goals')).toBe('/goals');
    expect(withoutQuery(undefined)).toBeUndefined();
  });

  it('is off in builds without a DSN (tests, local development)', () => {
    expect(isMonitoringOn).toBe(false);
  });
});
