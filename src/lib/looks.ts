export const lookChoices = ['plain', 'dawn', 'dusk', 'auto'] as const;
export type LookChoice = typeof lookChoices[number];
export type Look = Exclude<LookChoice, 'auto'>;
export type LookPrayerClock = { fajr?: string; maghrib?: string; tz?: string };

export const looksEnabled = import.meta.env.VITE_LOOKS === 'true';
export const LOOK_KEY = 'wmt.look';
export const LOOK_CLOCK_KEY = 'wmt.look.prayers';
export const LOOK_CHANGED_EVENT = 'wmt:look-changed';
const bar = { plain: '#ffffff', dawn: '#f6f1e8', dusk: '#141118' };

/** Nothing chosen on this device: Auto (Muheez, for go-live). Plain is a choice like any other, and is kept. */
export const DEFAULT_LOOK: LookChoice = 'auto';
export function parseLook(value: unknown): LookChoice {
  return lookChoices.find((choice) => choice === value) ?? DEFAULT_LOOK;
}

/**
 * The /dev sample pages are left out of production builds (DEV-PROD, #540), and so are their paths here: a production
 * build names no /dev page at all (scripts/build/dev-pages.mjs checks). index.html's list keeps /dev/website, which
 * is only ever a page in previews.
 */
const devOnly = import.meta.env.VITE_WMT_BUILD !== 'production';
const devPublic: readonly string[] = devOnly ? ['/dev/website'] : [];

export function isPublicLookRoute(pathname: string): boolean {
  const path = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  return ['/', '/about', '/how-it-works', '/rules', '/manifesto', '/2027'].includes(path) || devPublic.includes(path)
    || /^(?:\/dev)?\/join(?:\/|$)/.test(path)
    || /^\/(?:privacy|terms|contact|verify)(?:\/|$)/.test(path);
}

const toMinute = (value: unknown): number | null =>
  typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
    ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : null;

function clockMinute(now: Date, tz?: string): number {
  if (tz) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(now);
      return Number(parts.find((p) => p.type === 'hour')?.value) * 60
        + Number(parts.find((p) => p.type === 'minute')?.value);
    } catch { /* A stale or unsupported zone falls back to the device clock. */ }
  }
  return now.getHours() * 60 + now.getMinutes();
}

export function resolveLook(enabled: boolean, stored: unknown, now: Date, prayers?: LookPrayerClock): Look {
  if (!enabled) return 'plain';
  const choice = parseLook(stored);
  if (choice !== 'auto') return choice;
  let start = toMinute(prayers?.fajr);
  let end = toMinute(prayers?.maghrib);
  if (start === null || end === null || start === end) {
    start = 360;
    end = 1110;
  }
  const current = clockMinute(now, prayers?.tz);
  const daylight = start < end ? current >= start && current < end : current >= start || current < end;
  return daylight ? 'dawn' : 'dusk';
}

let deviceChoice: LookChoice | undefined;
let deviceClock: LookPrayerClock | undefined;

export function readLookChoice(): LookChoice {
  if (!looksEnabled) return 'plain';
  try { return deviceChoice ?? parseLook(localStorage.getItem(LOOK_KEY)); }
  catch { return deviceChoice ?? DEFAULT_LOOK; }
}

export function setLookChoice(choice: LookChoice): void {
  if (!looksEnabled) return;
  deviceChoice = choice;
  try {
    localStorage.setItem(LOOK_KEY, choice);
    deviceChoice = undefined;
  } catch { /* Keep the choice in this tab when storage is blocked. */ }
  window.dispatchEvent(new Event(LOOK_CHANGED_EVENT));
}

function readLookClock(): LookPrayerClock | undefined {
  if (deviceClock) return deviceClock;
  try {
    const data: unknown = JSON.parse(localStorage.getItem(LOOK_CLOCK_KEY) ?? 'null');
    return data && typeof data === 'object' ? data as LookPrayerClock : undefined;
  } catch { return undefined; }
}

export function rememberLookClock(clock: LookPrayerClock): void {
  if (!looksEnabled || readLookChoice() !== 'auto') return;
  const next = JSON.stringify({ fajr: clock.fajr, maghrib: clock.maghrib, tz: clock.tz });
  if (next === JSON.stringify(readLookClock())) return;
  deviceClock = clock;
  try { localStorage.setItem(LOOK_CLOCK_KEY, next); } catch { /* Still available in this tab. */ }
  window.dispatchEvent(new Event(LOOK_CHANGED_EVENT));
}

const skyRoutes: Record<string, string> = {
  '/today': 'today', '/goals': 'goals', '/community': 'community',
  '/grow/quran': 'quran', '/grow/learn': 'grow', '/grow/money': 'grow',
  '/goals/year': 'goals', '/goals/archive': 'goals',
  '/you': 'you', '/community/family': 'family', '/today/close': 'close',
  '/you/manifesto': 'manifesto', '/welcome/manifesto': 'manifesto', '/spaces/new': 'new-group',
  // M-11: every screen that opens with a big number stands under the same sky. '*' is one path part.
  '/you/grace': 'page', '/you/membership': 'page', '/you/history': 'page', '/you/shop': 'page', '/you/invite': 'page',
  '/goals/plan': 'page', '/goals/review/*': 'page', '/community/seasons/*': 'page',
  '/today/missed/*': 'page', '/admin/missed-days/day': 'page',
  ...(import.meta.env.VITE_GOAL_SIMULATOR === 'true' && import.meta.env.VITE_GOAL_SIMULATOR_2 === 'true' ? { '/goals/future': 'page' } : {}), // GOAL-SIM 2
  ...(devOnly ? devSkyRoutes() : {}),
};
/** The same skies for the /dev sample pages, in previews only. */
function devSkyRoutes(): Record<string, string> {
  return {
    '/dev/today': 'today', '/dev/goals': 'goals', '/dev/community': 'community', '/dev/community/voices': 'community', '/dev/seasons': 'community',
    '/dev/quran': 'quran', '/dev/learn': 'grow', '/dev/money': 'grow',
    '/dev/goals/year': 'goals', '/dev/goals/archive': 'goals', '/dev/looks-states/community': 'community',
    '/dev/you': 'you', '/dev/family': 'family', '/dev/today/close': 'close',
    '/dev/you/manifesto': 'manifesto', '/dev/welcome/manifesto': 'manifesto', '/dev/new-space': 'new-group',
    '/dev/you/grace': 'page', '/dev/you/membership': 'page', '/dev/you/history': 'page', '/dev/you/shop': 'page', '/dev/you/invite': 'page',
    '/dev/goals/plan': 'page', '/dev/goals/future': 'page', '/dev/today/missed/*': 'page', '/dev/you/missed-days/day': 'page',
  };
}

let pending: Look | undefined;

export function updateDocumentLook(path: string, animate = true): void {
  const next = resolveLook(looksEnabled && !isPublicLookRoute(path), readLookChoice(), new Date(), readLookClock());
  const root = document.documentElement;
  const at = path.replace(/\/+$/, '');
  const sky = looksEnabled ? skyRoutes[at] ?? skyRoutes[at.replace(/[^/]+$/, '*')] : undefined;
  if (sky) root.dataset.lookSky = sky;
  else delete root.dataset.lookSky;
  if ((pending ?? root.dataset.look) === next) return;

  const apply = () => {
    root.dataset.look = next;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bar[next]);
  };
  // SENTRY-3 (WMT-V2-APP-7): a transition started while the tab is hidden (the app in the background, the phone
  // locked) is aborted with InvalidStateError. Then the look changes at once, with nothing to animate anyway.
  if (!animate || isPublicLookRoute(path) || window.matchMedia('(prefers-reduced-motion: reduce)').matches
      || typeof document.startViewTransition !== 'function' || document.visibilityState !== 'visible') {
    pending = undefined;
    delete root.dataset.lookTransition;
    apply();
    return;
  }
  pending = next;
  root.dataset.lookTransition = '';
  let transition: ViewTransition;
  try {
    transition = document.startViewTransition(() => {
      if (pending === next) apply();
    });
  } catch {
    pending = undefined;
    delete root.dataset.lookTransition;
    apply();
    return;
  }
  const cleanup = () => {
    if (pending === next) {
      // An aborted transition may never have run its update: the look still changes.
      if (root.dataset.look !== next) apply();
      pending = undefined;
      delete root.dataset.lookTransition;
    }
  };
  void transition.finished.then(cleanup, cleanup);
  // SENTRY-3: an aborted transition rejects these too; that isn't an error.
  void transition.ready?.catch(() => undefined);
  void transition.updateCallbackDone?.catch(() => undefined);
}
