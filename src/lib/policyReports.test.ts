import { expect, it, vi } from 'vitest';
import { blockedSite, watchPolicy } from './policyReports';

const event = (over: Partial<SecurityPolicyViolationEvent>) =>
  Object.assign(new Event('securitypolicyviolation'), { effectiveDirective: 'connect-src', blockedURI: '', sourceFile: '', disposition: 'enforce', ...over });

it('AUD-07: reports a stopped site once, by its name only', () => {
  const target = new EventTarget();
  const report = vi.fn();
  watchPolicy(target, report);
  target.dispatchEvent(event({ blockedURI: 'https://files.example.test/private/photo.jpg?X-Amz-Signature=secret' }));
  target.dispatchEvent(event({ blockedURI: 'https://files.example.test/another.jpg' }));
  target.dispatchEvent(event({ blockedURI: 'https://files.example.test/a.jpg', effectiveDirective: 'img-src', disposition: 'report' }));
  expect(report.mock.calls.map(([error]) => (error as Error).message)).toEqual([
    'Blocked by the Content-Security-Policy: connect-src https://files.example.test',
    'Would be blocked by the Content-Security-Policy: img-src https://files.example.test',
  ]);
  expect(JSON.stringify(report.mock.calls)).not.toContain('secret');
});

it.each([
  ['an extension’s request', { blockedURI: 'https://ads.example.test/', sourceFile: 'chrome-extension://abc/inject.js' }],
  ['an extension’s request in Safari', { blockedURI: 'https://ads.example.test/', sourceFile: 'safari-web-extension://abc/inject.js' }],
  ['an extension’s own file', { blockedURI: 'moz-extension://abc/icon.png' }],
  ['a script an in-app browser writes in', { blockedURI: 'inline' }],
])('AUD-07: leaves out %s', (_, over) => {
  expect(blockedSite(event(over) as SecurityPolicyViolationEvent)).toBeNull();
});

it('a script from a site we never use (Facebook, put in by another app’s browser) is left out; anything else is still reported', () => {
  const site = (over: Partial<SecurityPolicyViolationEvent>) => blockedSite(event(over) as SecurityPolicyViolationEvent);
  expect(site({ effectiveDirective: 'script-src-elem', blockedURI: 'https://connect.facebook.net/en_US/fbevents.js' })).toBeNull();
  expect(site({ effectiveDirective: 'script-src', blockedURI: 'https://connect.facebook.net/sdk.js' })).toBeNull();
  // The same site in another rule, and another script site, are still reported.
  expect(site({ effectiveDirective: 'connect-src', blockedURI: 'https://connect.facebook.net/tr' })).toBe('https://connect.facebook.net');
  expect(site({ effectiveDirective: 'script-src-elem', blockedURI: 'https://cdn.example.test/x.js' })).toBe('https://cdn.example.test');
});
