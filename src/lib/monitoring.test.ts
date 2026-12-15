import { describe, expect, it } from 'vitest';
import { isChunkErrorReport, isMonitoringOn, withoutQuery } from './monitoring';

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

  it('WMT-V2-APP-4: a screen whose code is gone after a deploy is not reported (the app reloads instead)', () => {
    const chrome = new TypeError('Failed to fetch dynamically imported module: https://9edfab66.wmt-v2.pages.dev/assets/Today-abc.js');
    expect(isChunkErrorReport({}, { originalException: chrome })).toBe(true);
    const safari = { exception: { values: [{ value: 'Importing a module script failed.' }] } };
    expect(isChunkErrorReport(safari, {})).toBe(true);
    const firefox = { exception: { values: [{ value: 'error loading dynamically imported module' }] } };
    expect(isChunkErrorReport(firefox)).toBe(true);
  });

  it('WMT-V2-APP-4: every other error is still reported', () => {
    expect(isChunkErrorReport({}, { originalException: new Error('Cannot read properties of undefined') })).toBe(false);
    expect(isChunkErrorReport({ exception: { values: [{ value: 'NetworkError when attempting to fetch resource.' }] } })).toBe(false);
    expect(isChunkErrorReport({ exception: { values: [{}] } }, { originalException: 'a string' })).toBe(false);
    expect(isChunkErrorReport({})).toBe(false);
  });
});
