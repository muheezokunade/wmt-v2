/**
 * MAIN-ADDRESS (Muheez, 24 Dec): from midday on Sunday 27 December wemovetomorrow.com is WMT's public pages, and the app stays at
 * app.wemovetomorrow.com. Both serve this same build, so a page looks at the address it was opened on. docs/runbooks/main-address.md.
 *
 * Only pages people read open on the main address. Joining and signing in keep things in the browser (the wish to join, a friend's code,
 * the sign-in itself), and a browser keeps them for one address, so all of that happens on the app's.
 */
export const MAIN_ORIGIN = 'https://wemovetomorrow.com';
export const APP_ORIGIN = 'https://app.wemovetomorrow.com';

/** The main address, with www or without. Never app., a group's own address, staging or a preview. */
export const onMainAddress = (hostname: string): boolean => /^(?:www\.)?wemovetomorrow\.com$/i.test(hostname);

const READ_HERE = /^\/(?:|about|how-it-works|rules|manifesto|privacy|terms|contact|goal-setting-night|events\/[^/]+(?:\/recording)?)$/;
/** The old app's public pages that have another name now. */
const RENAMED: Record<string, string> = {
  '/belt-system': '/how-it-works#belts', '/resources': '/how-it-works', '/muslim-accountability-community': '/about',
};
/** The old app's own screens, as people bookmarked them. Anything else keeps its address: the app has it, or says it isn't there. */
const OLD_SCREENS = new Set(`home checklist dashboard buddies buddy-health-check carryover comeback courses duawall export
  family finish-line gooddeeds insights journal launchpad leaderboard leave monthend more notifications pardons penalties quran-circle
  sidequest support-mentor support-plan taskhistory wallet weekly wins`.split(/\s+/).map((name) => '/' + name));

/** Where an address opened on wemovetomorrow.com should open instead, or null when it's right as it is. */
export function whereItOpens(url: URL, friend: string | null = null): string | null {
  if (!onMainAddress(url.hostname)) return null;
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const rest = url.search + url.hash;
  if (RENAMED[path]) return MAIN_ORIGIN + RENAMED[path];
  if (READ_HERE.test(path)) return url.hostname.toLowerCase().startsWith('www.') ? MAIN_ORIGIN + path + rest : null;
  if (path === '/2027' || path.startsWith('/join/')) {
    const join = new URL(APP_ORIGIN + (path === '/2027' ? '/join/2027' : path) + rest);
    if (friend && !join.searchParams.has('friend')) join.searchParams.set('friend', friend);
    return join.href;
  }
  // The old app's own sign-up and sign-in pages: joining is Join, signing in is sign-in (never a "not found").
  if (path === '/signup') return whereItOpens(new URL(MAIN_ORIGIN + '/join/2027' + rest), friend);
  if (path === '/login' || path === '/forgot-password') return APP_ORIGIN + '/signin';
  if (OLD_SCREENS.has(path)) return APP_ORIGIN + '/today';
  if (path === '/rant') return APP_ORIGIN + '/community';
  // Joined to the origin as text, so "//somewhere.else" stays a path of ours.
  return APP_ORIGIN + path + rest;
}

/**
 * The old app left a worker and its files on every phone that opened it, and shows them when there's no connection. The first page
 * opened here with a connection takes them away. public/push-sw.js does the same for an old app that is still open.
 */
export async function endOldApp(): Promise<void> {
  try {
    const workers = (await navigator.serviceWorker?.getRegistrations?.()) ?? [];
    await Promise.all(workers.map((worker) => worker.unregister()));
    if (typeof caches !== 'undefined') await Promise.all((await caches.keys()).map((name) => caches.delete(name)));
  } catch {
    // A private window, or storage off: then nothing was kept either.
  }
}

/** Opened from the old app's icon on the home screen, not in a browser. */
export const fromOldIcon = (): boolean =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
