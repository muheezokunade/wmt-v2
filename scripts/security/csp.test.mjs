import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, fillHeaders, GOOGLE_SIGN_IN, headerLine, inlineScripts, LONGEST_LINE, PLACEHOLDER, RECITATIONS, stamp } from './csp';

const html = readFileSync('index.html', 'utf8');
// As long as real addresses get (a 20-letter project, a long workers.dev name).
const sub = 'https://wmt-registration-production.a-long-account-name.workers.dev';
const env = {
  VITE_SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co', VITE_FILES_URL: sub, VITE_PAYMENTS_URL: sub.replace('registration', 'payments'),
  VITE_QURAN_READER_URL: sub.replace('registration', 'quran'), VITE_NOTIFY_URL: sub.replace('registration', 'notify'), VITE_COACH_URL: sub.replace('registration', 'coach'),
  VITE_WEBSITE_REGISTRATION_URL: sub, VITE_SENTRY_DSN: 'https://0123456789abcdef0123456789abcdef@o4500000000000000.ingest.de.sentry.io/4500000000000000',
};
const rules = (text) => Object.fromEntries(text.split('; ').map((rule) => [rule.split(' ')[0], rule.split(' ').slice(1)]));

describe('AUD-07 Content-Security-Policy', () => {
  const policy = contentSecurityPolicy(env, html);

  it('runs our files, the two scripts in the page (the look, and the BOOT-RECOVERY guard), Paystack and Turnstile, and no other script', () => {
    expect(rules(policy)['script-src']).toEqual(["'self'", ...Array(2).fill(expect.stringMatching(/^'sha256-[A-Za-z0-9+/]{43}='$/)), 'https://js.paystack.co',
      'https://checkout.paystack.com', 'https://applepay.cdn-apple.com', 'https://pay.google.com', 'https://challenges.cloudflare.com']);
    expect(rules(policy)['object-src']).toEqual(["'none'"]);
    expect(rules(policy)['frame-ancestors']).toEqual(["'none'"]);
  });

  it('never opens a rule to everything', () => {
    for (const [name, sources] of Object.entries(rules(policy))) {
      for (const source of sources) {
        expect(`${name} ${source}`).not.toMatch(/ (\*|https?:|'unsafe-eval'|'unsafe-hashes')$/);
        if (name !== 'style-src') expect(source).not.toBe("'unsafe-inline'");
      }
    }
  });

  it('lets the app reach this build’s Supabase, Workers and Sentry, and drops the key from the Sentry address', () => {
    expect(rules(policy)['connect-src']).toEqual(expect.arrayContaining([env.VITE_SUPABASE_URL, 'wss://abcdefghijklmnopqrst.supabase.co',
      env.VITE_FILES_URL, env.VITE_PAYMENTS_URL, env.VITE_QURAN_READER_URL, env.VITE_NOTIFY_URL, env.VITE_COACH_URL, 'https://o4500000000000000.ingest.de.sentry.io']));
    expect(policy).not.toContain('0123456789abcdef');
  });

  it('copes with settings that are missing or on this site', () => {
    const bare = contentSecurityPolicy({ VITE_QURAN_READER_URL: '/__reader', VITE_FILES_URL: '' }, html);
    expect(bare).not.toMatch(/undefined|__reader| {2}/);
  });

  it('takes the fingerprint of the exact script in the page', () => {
    const script = "\n  alert('x');\n";
    expect(inlineScripts(`<script type="module" src="/a.js"></script><script>${script}</script>`))
      .toEqual([`'sha256-${createHash('sha256').update(script).digest('base64')}'`]);
  });

  it('fits in the one line Pages reads, in public/_headers', () => {
    const line = headerLine(env, policy);
    expect(line.length).toBeLessThan(LONGEST_LINE);
    const filled = fillHeaders(readFileSync('public/_headers', 'utf8'), line);
    expect(filled).toContain(`\n  Content-Security-Policy: default-src 'self'`);
    expect(filled).not.toContain(PLACEHOLDER);
    expect(() => fillHeaders('/*\n  X: y\n', line)).toThrow('exactly once');
    expect(() => fillHeaders(`/*\n  ${PLACEHOLDER}\n`, 'x'.repeat(LONGEST_LINE + 1))).toThrow('ignores a line');
  });

  it('CSP_MODE=report blocks nothing, and any other value enforces', () => {
    expect(headerLine({ CSP_MODE: 'report' }, policy)).toMatch(/^Content-Security-Policy-Report-Only: /);
    for (const CSP_MODE of [undefined, '', 'off', 'Report']) expect(headerLine({ CSP_MODE }, policy)).toMatch(/^Content-Security-Policy: /);
  });

  it('marks the page, so an installed app takes a new policy', () => {
    const page = '<html><head></head></html>';
    expect(stamp(page, 'a')).not.toBe(stamp(page, 'b'));
  });

  it('allows every place the Quran Worker lets a recitation come from', () => {
    const worker = readFileSync('workers/quran/src/index.ts', 'utf8').match(/audioHosts = new Set\(\[([^\]]+)\]/)?.[1] ?? '';
    expect(RECITATIONS).toEqual([...worker.matchAll(/'([^']+)'/g)].map(([, host]) => `https://${host}`));
  });

  it('B-17: allows Google\'s sign-in button only in a build that has it on, and still fits in one line', () => {
    expect(policy).not.toContain('accounts.google.com');
    const on = contentSecurityPolicy({ ...env, VITE_GOOGLE_BUTTON: 'true' }, html);
    expect(rules(on)['script-src']).toEqual(expect.arrayContaining(GOOGLE_SIGN_IN.script));
    expect(rules(on)['frame-src']).toEqual(expect.arrayContaining(GOOGLE_SIGN_IN.frame));
    expect(rules(on)['connect-src']).toEqual(expect.arrayContaining(GOOGLE_SIGN_IN.connect));
    expect(rules(on)['style-src']).toEqual(expect.arrayContaining(GOOGLE_SIGN_IN.style));
    expect(rules(on)['script-src']).not.toContain('https://accounts.google.com');
    expect(headerLine(env, on).length).toBeLessThan(LONGEST_LINE);
    for (const value of ['false', '', undefined]) expect(contentSecurityPolicy({ ...env, VITE_GOOGLE_BUTTON: value }, html)).not.toContain('accounts.google.com');
  });
});
