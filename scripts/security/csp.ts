/**
 * AUD-07: the Content-Security-Policy, the browser's list of where this app may load code, pictures and sound
 * from and send data to. Anything else is refused, so a script someone manages to put on a page can't run or
 * report back.
 *
 * It's made with the build, not typed into public/_headers: the addresses of Supabase and our Workers differ
 * between staging and production, and the small scripts in index.html are allowed by their fingerprints, which
 * change whenever they do. docs/security/content-security-policy.md says what each entry is for.
 */
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

type Env = Record<string, string | undefined>;
type Policy = Record<string, string[]>;

/** The line in public/_headers that the build fills in. */
export const PLACEHOLDER = '__WMT_CONTENT_SECURITY_POLICY__';
/** Cloudflare Pages ignores a _headers line longer than this. */
export const LONGEST_LINE = 2000;

const SELF = "'self'";
const TURNSTILE = 'https://challenges.cloudflare.com';
const PAYSTACK = ['https://js.paystack.co', 'https://checkout.paystack.com'];
const WALLETS = ['https://applepay.cdn-apple.com', 'https://pay.google.com'];
/** An event's recording plays inside its page (EVENT-RECORDING). This address sets no cookie until someone presses play. */
const YOUTUBE = 'https://www.youtube-nocookie.com';
const QURAN_FONTS = 'https://verses.quran.foundation';
/**
 * B-17 route D: Google's own sign-in button, as Google's setup page lists it (script, its iframe, its calls and its
 * styles). Only in a build with the button switched on.
 */
export const GOOGLE_SIGN_IN = {
  script: ['https://accounts.google.com/gsi/client'],
  frame: ['https://accounts.google.com/gsi/'],
  connect: ['https://accounts.google.com/gsi/'],
  style: ['https://accounts.google.com/gsi/style'],
};
/** The hosts workers/quran lets a recitation come from. */
export const RECITATIONS = ['https://verses.quran.foundation', 'https://verses.quran.com', 'https://audio.qurancdn.com',
  'https://download.quranicaudio.com', 'https://quranicaudio.com'];
/** Members' photos and voice notes: short-lived links straight to the private bucket. */
const FILES = 'https://*.r2.cloudflarestorage.com';

/** The origin of a build setting; a path on this site ("/__reader") or nothing needs no entry. */
function origin(value: string | undefined): string[] {
  if (!value || value.startsWith('/')) return [];
  try { return [new URL(value).origin]; } catch { return []; }
}

/** The fingerprints of the scripts written into the page itself. */
export function inlineScripts(html: string): string[] {
  return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(([, attributes]) => !/\bsrc\s*=/i.test(attributes ?? ''))
    .map(([, , body]) => `'sha256-${createHash('sha256').update(body ?? '').digest('base64')}'`);
}

export function contentSecurityPolicy(env: Env, html: string): string {
  const supabase = origin(env.VITE_SUPABASE_URL);
  const files = origin(env.VITE_FILES_URL);
  const google = env.VITE_GOOGLE_BUTTON === 'true' ? GOOGLE_SIGN_IN : { script: [], frame: [], connect: [], style: [] };
  const policy: Policy = {
    'default-src': [SELF],
    'script-src': [SELF, ...inlineScripts(html), ...PAYSTACK, ...WALLETS, TURNSTILE, ...google.script],
    // React and Paystack set styles in the page. A style can't run code.
    'style-src': [SELF, "'unsafe-inline'", ...google.style],
    'img-src': [SELF, 'data:', 'blob:', ...files, FILES],
    'font-src': [SELF, 'data:', QURAN_FONTS],
    'media-src': [SELF, 'blob:', ...files, FILES, ...RECITATIONS],
    'connect-src': [SELF, ...supabase, ...supabase.map((url) => url.replace(/^http/, 'ws')), ...files,
      ...origin(env.VITE_PAYMENTS_URL), ...origin(env.VITE_QURAN_READER_URL), ...origin(env.VITE_NOTIFY_URL), ...origin(env.VITE_COACH_URL),
      ...origin(env.VITE_WEBSITE_REGISTRATION_URL), ...origin(env.VITE_SENTRY_DSN),
      'https://api.aladhan.com', 'https://api.paystack.co', 'https://standard.paystack.co', 'https://checkout.paystack.com', ...google.connect],
    'frame-src': ['https://checkout.paystack.com', 'https://standard.paystack.co', 'https://pay.google.com', TURNSTILE, YOUTUBE, ...google.frame],
    'worker-src': [SELF],
    'manifest-src': [SELF],
    'object-src': ["'none'"],
    'base-uri': [SELF],
    'form-action': [SELF],
    'frame-ancestors': ["'none'"],
  };
  return Object.entries(policy).map(([name, sources]) => `${name} ${[...new Set(sources)].join(' ')}`).join('; ');
}

/**
 * The header line. CSP_MODE=report (a variable in the GitHub environment) turns it into a trial that blocks
 * nothing and still tells Sentry: the way out if it ever stops something members need. Anything else enforces it.
 */
export function headerLine(env: Env, policy: string): string {
  return `${env.CSP_MODE === 'report' ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy'}: ${policy}`;
}

/** public/_headers with the line filled in. Refuses to build a site whose policy would be missing or ignored. */
export function fillHeaders(headers: string, line: string): string {
  if (headers.split(PLACEHOLDER).length !== 2) throw new Error(`public/_headers needs ${PLACEHOLDER} exactly once`);
  if (line.length > LONGEST_LINE) throw new Error(`The Content-Security-Policy is ${line.length} characters; Pages ignores a line over ${LONGEST_LINE}`);
  return headers.replace(PLACEHOLDER, () => line);
}

/**
 * An installed app keeps the page, and the headers it came with, until the page itself changes. This mark in the
 * page changes with the policy, so a new policy reaches everyone with the next version check (D-16, one minute).
 */
export function stamp(html: string, line: string): string {
  const mark = createHash('sha256').update(line).digest('hex').slice(0, 12);
  return html.replace('</head>', `  <meta name="wmt-policy" content="${mark}" />\n  </head>`);
}

/** The Vite plugin: marks the page, then writes the policy into dist/_headers once the files are there. */
export function cspPlugin(env: () => Env) {
  let line = '';
  return {
    name: 'wmt-csp',
    apply: 'build' as const,
    transformIndexHtml: {
      order: 'post' as const,
      handler(html: string) {
        line = headerLine(env(), contentSecurityPolicy(env(), html));
        return stamp(html, line);
      },
    },
    async writeBundle({ dir = 'dist' }: { dir?: string }) {
      const page = await readFile(join(dir, 'index.html'), 'utf8');
      const missing = inlineScripts(page).filter((hash) => !line.includes(hash));
      if (missing.length) throw new Error('A script in index.html changed after its fingerprint was taken');
      const file = join(dir, '_headers');
      await writeFile(file, fillHeaders(await readFile(file, 'utf8'), line));
    },
  };
}
