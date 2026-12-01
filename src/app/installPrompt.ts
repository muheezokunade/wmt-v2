// Catches Chrome's install prompt as early as possible (it fires once, often before React renders)
// and tells the UI whether the app can be installed, and how.

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export type InstallMode = 'prompt' | 'ios' | 'installed' | 'none';

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia?.('(display-mode: standalone)').matches === true || nav.standalone === true;
}

/** iPhone or iPad in a browser tab: no install prompt exists, so we show the Share steps. */
export function isIosBrowser(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  const iOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof document !== 'undefined' && 'ontouchend' in document);
  return iOS && !isStandalone();
}

export type IosBrowser = 'safari' | 'chrome' | 'other';

/** Which iPhone browser, so the Add to Home Screen steps point at the right Share button. */
export function iosBrowser(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent): IosBrowser {
  if (/CriOS\//.test(ua)) return 'chrome';
  if (/FxiOS\/|EdgiOS\/|OPiOS\/|DuckDuckGo\//.test(ua)) return 'other';
  return /Safari\//.test(ua) ? 'safari' : 'other';
}

export function installMode(): InstallMode {
  if (isStandalone()) return 'installed';
  if (deferred) return 'prompt';
  if (isIosBrowser()) return 'ios';
  return 'none';
}

export function startInstallListener() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });
}

export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  const event = deferred;
  deferred = null;
  await event.prompt();
  const choice = await event.userChoice;
  notify();
  return choice.outcome === 'accepted';
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// "Later" hides the card for the rest of the day (07 C2: Later hides it for today).
const LATER_KEY = 'wmt:install-later';

export function hiddenToday(now = new Date()): boolean {
  try {
    return window.localStorage.getItem(LATER_KEY) === now.toDateString();
  } catch {
    return false;
  }
}

export function hideForToday(now = new Date()) {
  try {
    window.localStorage.setItem(LATER_KEY, now.toDateString());
  } catch {
    // Storage blocked (private mode): the card simply comes back next visit.
  }
}
