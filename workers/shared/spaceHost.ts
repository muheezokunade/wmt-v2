/**
 * MT-08: a Space's own address, <slug>.wemovetomorrow.com. Off unless the app is built with VITE_SPACE_HOSTS=true (and
 * the Workers run with ALLOW_SPACE_ORIGINS=true). The app and the Workers read this one file. docs/spaces/subdomains.md
 * says what has to be set up before it can be switched on.
 */
export const SPACE_DOMAIN = 'wemovetomorrow.com';
export const APP_HOST = 'app.' + SPACE_DOMAIN;

/**
 * Names no Space may have: addresses we use or may need, and ones that would look like us. The database refuses the
 * same list (private.reserved_space_slugs); spaceHost.test.ts fails when the two differ.
 */
export const RESERVED_SLUGS = [
  'about', 'account', 'accounts', 'admin', 'api', 'app', 'assets', 'auth', 'billing', 'blog', 'cdn', 'contact', 'dashboard', 'dev', 'docs',
  'donate', 'eao', 'educate-an-orphan', 'email', 'files', 'ftp', 'go', 'help', 'home', 'id', 'img', 'info', 'join', 'legal', 'live', 'login',
  'mail', 'media', 'mx', 'news', 'notify', 'ns1', 'ns2', 'official', 'old', 'pay', 'payments', 'platform', 'preview', 'privacy', 'prod',
  'production', 'quran', 'root', 'security', 'shop', 'signin', 'signup', 'smtp', 'spaces', 'sso', 'staff', 'staging', 'static', 'status',
  'store', 'support', 'system', 'team', 'terms', 'test', 'verify', 'web', 'webmail', 'wemovetomorrow', 'wmt-admin', 'wmt-support', 'www',
] as const;

/** As spaces.slug allows: 3 to 40 of a-z, 0-9 and -, not starting or ending with -. */
const SLUG = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const reserved = new Set<string>(RESERVED_SLUGS);

/** The Space an address belongs to: "noor.wemovetomorrow.com" is "noor". Null for the app, the website and anything else. */
export function spaceSlugFromHost(hostname: string): string | null {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host.endsWith('.' + SPACE_DOMAIN)) return null;
  const slug = host.slice(0, -SPACE_DOMAIN.length - 1);
  // xn-- names can look like another Space's in letters from another alphabet.
  return SLUG.test(slug) && !slug.startsWith('xn--') && !reserved.has(slug) ? slug : null;
}

/** A browser's Origin header from a Space's address: https, no port, nothing after the name. */
export function isSpaceOrigin(origin: string): boolean {
  const host = /^https:\/\/([a-z0-9.-]+)$/.exec(origin)?.[1];
  return host !== undefined && !host.endsWith('.') && spaceSlugFromHost(host) !== null;
}
