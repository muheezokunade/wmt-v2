/**
 * ONE-RELEASE (engineering audit, Reviewer #830 25 Dec 23:15): the commit this app was built from. It's written into
 * index.html (<meta name="wmt-release">) at build time, not into the JavaScript: baked into the bundle, a new commit id
 * renamed most of the app's files, so every phone downloaded the app again and every open page was left on old files.
 * Sentry's release and a problem report's version read it from here.
 */
export function appRelease(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const value = document.querySelector('meta[name="wmt-release"]')?.getAttribute('content')?.trim();
  return value || undefined;
}
