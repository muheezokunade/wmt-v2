import { describe, expect, it } from 'vitest';
import { appSampleRate, cleanCrumb, isChunkErrorReport, isMonitoringOn, isNoiseReport, isRepeatReport, withoutPost, withoutQuery } from './monitoring';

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

  it('SAFARI-IMPORT: a broken stored copy is still reported, since why it breaks isn’t known yet', () => {
    expect(isChunkErrorReport({}, { originalException: new SyntaxError("Importing binding name 't' is not found.") })).toBe(false);
    expect(isChunkErrorReport({ exception: { values: [{ value: "The requested module './a.js' does not provide an export named 'r'" }] } })).toBe(false);
  });

  it('WMT-V2-APP-4: every other error is still reported', () => {
    expect(isChunkErrorReport({}, { originalException: new Error('Cannot read properties of undefined') })).toBe(false);
    expect(isChunkErrorReport({ exception: { values: [{ value: 'NetworkError when attempting to fetch resource.' }] } })).toBe(false);
    expect(isChunkErrorReport({ exception: { values: [{}] } }, { originalException: 'a string' })).toBe(false);
    expect(isChunkErrorReport({})).toBe(false);
  });
});

// AUD2-11 (re-audit, #27, 18 Dec): the watchdog alerts through Sentry, and Sentry's free monthly quota can be used up by
// noisy app errors, after which alerts stop. The app samples its own errors, drops known noise and sends the same error from
// the same device once per 10 minutes. The Workers' job and watchdog alerts are never sampled (workers/shared/sentry.test.ts).
describe('AUD2-11: app errors leave Sentry quota for real alarms', () => {
  const report = (value: string, type = 'Error', frames: { filename?: string }[] = []) => ({
    exception: { values: [{ type, value, stacktrace: { frames } }] },
  });

  it('AUD3-SENTRY: sends every app error during the beta, in production too', () => {
    expect(appSampleRate('production')).toBe(1);
    expect(appSampleRate('staging')).toBe(1);
    expect(appSampleRate(undefined)).toBe(1);
  });

  it('AUD2-11: drops known noise: offline, aborted fetches, browser extensions and the ResizeObserver loop', () => {
    expect(isNoiseReport(report('Failed to fetch', 'TypeError'))).toBe(true);
    expect(isNoiseReport(report('Load failed', 'TypeError'))).toBe(true);
    // Sentry adds the address (WMT-V2-APP-G).
    expect(isNoiseReport(report('Load failed (wemovetomorrow.com)', 'TypeError'))).toBe(true);
    expect(isNoiseReport(report('Failed to fetch (app.wemovetomorrow.com)', 'TypeError'))).toBe(true);
    expect(isNoiseReport(report('NetworkError when attempting to fetch resource.', 'TypeError'))).toBe(true);
    expect(isNoiseReport(report('The Internet connection appears to be offline.'))).toBe(true);
    expect(isNoiseReport({}, { originalException: new DOMException('The user aborted a request.', 'AbortError') })).toBe(true);
    expect(isNoiseReport(report('signal is aborted without reason', 'AbortError'))).toBe(true);
    expect(isNoiseReport(report('ResizeObserver loop completed with undelivered notifications.'))).toBe(true);
    expect(isNoiseReport(report('ResizeObserver loop limit exceeded'))).toBe(true);
    expect(isNoiseReport(report('x is not a function', 'TypeError', [{ filename: 'chrome-extension://abcdef/content.js' }]))).toBe(true);
    expect(isNoiseReport(report('oops', 'Error', [{ filename: 'moz-extension://1234/inject.js' }]))).toBe(true);
    expect(isNoiseReport(report('oops', 'Error', [{ filename: 'safari-web-extension://1234/inject.js' }]))).toBe(true);
  });

  it('AUD2-11: keeps every real error, including one thrown by our own code after an extension frame', () => {
    expect(isNoiseReport(report("Cannot read properties of undefined (reading 'id')", 'TypeError'))).toBe(false);
    expect(isNoiseReport(report('oops', 'Error', [{ filename: 'chrome-extension://abc/x.js' }, { filename: 'https://app.test/assets/Today.js' }]))).toBe(false);
    expect(isNoiseReport({}, { originalException: new Error('Payment failed') })).toBe(false);
    expect(isNoiseReport({})).toBe(false);
    expect(isNoiseReport(report('Payment aborted by the bank'))).toBe(false);
    expect(isNoiseReport(report('Load failed (a) for the goals'))).toBe(false);
  });

  it('AUD2-11: sends the same error from the same device once per 10 minutes', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const event = report('Payment failed', 'Error', [{ filename: 'https://app.test/assets/Pay.js' }]);
    const other = report('Goal not saved', 'Error', [{ filename: 'https://app.test/assets/Goals.js' }]);
    const t0 = 1_000_000;
    expect(isRepeatReport(event, t0, storage)).toBe(false);
    expect(isRepeatReport(event, t0 + 60_000, storage)).toBe(true);
    expect(isRepeatReport(other, t0 + 60_000, storage)).toBe(false);
    expect(isRepeatReport(event, t0 + 9 * 60_000, storage)).toBe(true);
    expect(isRepeatReport(event, t0 + 10 * 60_000 + 1, storage)).toBe(false);
  });

  it('AUD2-11: a device whose storage is blocked still de-duplicates, for this page', () => {
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    const event = report('Only once', 'Error');
    expect(isRepeatReport(event, 5_000, blocked)).toBe(false);
    expect(isRepeatReport(event, 6_000, blocked)).toBe(true);
  });
});

// ANON-COMMENTS: a report carries the member's account id. With the post they had open, or the time they commented, whoever
// reads the report could tell whose a comment without a name is.
describe('a report never ties a member to a comment', () => {
  const post = '/community/post/a0c00000-0000-4000-8000-000000000010';
  it('takes the post out of an address', () => {
    expect(withoutPost(`https://x.test${post}`)).toBe('https://x.test/community/post');
    expect(withoutPost(`${post}/`)).toBe('/community/post/');
    expect(withoutPost('/community/new')).toBe('/community/new');
    expect(withoutPost(undefined)).toBeUndefined();
  });
  it('leaves out sending a comment and reading the post, from any page', () => {
    for (const call of ['reply_community_post', 'community_post'])
      expect(cleanCrumb({ category: 'fetch', data: { url: `https://db.test/rest/v1/rpc/${call}?x=1` } }, '/today')).toBeNull();
  });
  it('notes nothing done on a post’s page, taps and typing too', () => {
    for (const category of ['ui.click', 'ui.input', 'fetch', 'console']) expect(cleanCrumb({ category, data: { url: 'https://db.test/rest/v1/rpc/my_day' } }, post)).toBeNull();
  });
  it('a move to or from a post doesn’t say which', () => {
    expect(cleanCrumb({ category: 'navigation', data: { from: '/community?a=1', to: post } }, post)).toEqual({ category: 'navigation', data: { from: '/community', to: '/community/post' } });
  });
  it('everything else stays, without its query', () => {
    expect(cleanCrumb({ category: 'fetch', data: { url: 'https://db.test/rest/v1/rpc/my_day?day=1' } }, '/today')).toEqual({ category: 'fetch', data: { url: 'https://db.test/rest/v1/rpc/my_day' } });
    expect(cleanCrumb({ category: 'ui.click' }, '/community')).toEqual({ category: 'ui.click' });
  });
});
