// D-16: the app updates itself. The service worker skips waiting and claims open pages (vite.config),
// but a browser only looks for a new one when a page is loaded, so an app left open (or an iPhone
// home-screen app brought back) kept the old build for days. A worker built before skipWaiting was
// set waits for a SKIP_WAITING message instead, so we also send that to any waiting worker. Here we register the worker ourselves,
// ask it to check every 30 seconds and whenever the app comes back to the front.
//
// NO-SELF-RELOAD (Muheez, 22 Dec: "sometimes the page just reloads itself"): when a new worker took over we
// used to reload at once, in front of the member, after every release. Now the app never reloads while it's on
// screen. A "New version ready" bar waits for a tap on Refresh, or the app takes the new version by itself
// once it has been out of sight for a while, on a main screen with nothing under way.

// D-16 (audit, 6 Dec): every 30s, so a new deploy is picked up within a minute even counting the install.
const CHECK_EVERY_MS = 30_000;

let ready = false;
let putOff = false;
let holds = 0;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** Something that mustn't be lost to a reload (a recording) is going on; call the result when it ends. */
export function holdUpdates(): () => void {
  holds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
  };
}

function isTextField(el: HTMLElement): boolean {
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
  if (el.tagName !== 'INPUT') return false;
  return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'image'].includes((el as HTMLInputElement).type);
}

/** Typing into a field, or recording: a reload now would lose their work. */
export function isBusy(doc: Document = document): boolean {
  if (holds > 0) return true;
  const el = doc.activeElement as HTMLElement | null;
  return el ? isTextField(el) : false;
}

export function updateReady(): boolean {
  return ready;
}

/** Whether to show the bar: a new version is ready and the member hasn't said "Later" to it. */
export function updateOffered(): boolean {
  return ready && !putOff;
}

/** "Later": the bar goes until the next version, or the app takes this one while it's out of sight. */
export function putUpdateOff(): void {
  putOff = true;
  notify();
}

export function subscribeUpdate(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** How long the app has to be out of sight before it takes a new version by itself. */
export const AWAY_MS = 30_000;

// The main screens only. Anywhere deeper (a payment, a form, the code screen while she fetches the code from her
// email, the Qur'an reader) a member who switches apps for a minute must find the screen as she left it.
const MAIN_SCREEN = /^\/(today|goals|community|you|grow\/(quran|learn|money))\/?$/;

let typedOn: string | null = null;

/** Nothing on this page would be lost by loading it again while nobody is looking. */
export function safeWhileAway(doc: Document = document, path: string = window.location.pathname): boolean {
  if (!MAIN_SCREEN.test(path) || typedOn === path || isBusy(doc)) return false;
  // An open sheet, or a payment or "verify you're human" frame.
  if (doc.querySelector('dialog[open], [role="dialog"], [aria-modal="true"], iframe')) return false;
  return !Array.from(doc.querySelectorAll<HTMLMediaElement>('audio, video')).some((m) => !m.paused);
}

/** A new version has taken over: say so. Never reload here, the member may be looking. */
export function onNewVersion(): void {
  ready = true;
  putOff = false;
  notify();
}

/** Takes a waiting new version once the app has been out of sight for AWAY_MS. Returns a stop function. */
export function updateWhileAway(
  reload: () => void = () => window.location.reload(),
  safe: () => boolean = () => safeWhileAway(),
  doc: Document = document,
): () => void {
  let timer: number | undefined;
  const settle = () => {
    window.clearTimeout(timer);
    timer = undefined;
    if (!ready || doc.visibilityState !== 'hidden') return;
    const due = Date.now() + AWAY_MS;
    timer = window.setTimeout(() => {
      // A phone freezes an app in the background and runs its timers late, as it comes back to the front.
      // Then the member is about to look: leave it to the bar.
      const woken = Date.now() - due > AWAY_MS * 3;
      if (!woken && ready && doc.visibilityState === 'hidden' && safe()) reload();
    }, AWAY_MS);
  };
  // Something typed on this screen (even if no field has the cursor now) isn't thrown away.
  const typed = (event: Event) => {
    if (event.target instanceof HTMLElement && isTextField(event.target)) typedOn = window.location.pathname;
  };
  doc.addEventListener('visibilitychange', settle);
  doc.addEventListener('input', typed, true);
  const stop = subscribeUpdate(settle);
  return () => {
    window.clearTimeout(timer);
    doc.removeEventListener('visibilitychange', settle);
    doc.removeEventListener('input', typed, true);
    stop();
  };
}

type Registration = Pick<ServiceWorkerRegistration, 'waiting' | 'installing' | 'addEventListener'>;

/**
 * A new worker is installed and waiting: tell it to take over (controllerchange then shows the bar).
 * SENTRY-2 (WMT-V2-APP-8, #27 19 Dec): some browsers hand back no registration at all (a private
 * window, an in-app browser, a first visit with workers turned off). Then there's nothing to activate.
 */
export function activateWaiting(registration: Registration | null | undefined, hasController: () => boolean = () => Boolean(navigator.serviceWorker?.controller)): void {
  // On a first install there is nothing to replace; the worker activates by itself.
  const waiting = registration?.waiting;
  if (waiting && hasController()) waiting.postMessage({ type: 'SKIP_WAITING' });
}

/** Watches for a new worker finishing its install, then activates it. */
export function watchForWaiting(registration: Registration | null | undefined, hasController?: () => boolean): void {
  if (!registration) return;
  activateWaiting(registration, hasController);
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') activateWaiting(registration, hasController);
    });
  });
}

/** Registers the service worker and keeps it fresh. Production builds only (no worker in dev). */
export function startAppUpdates(): void {
  if (import.meta.env.DEV || !('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  // A first install also fires controllerchange (clientsClaim); only a swap of workers is an update.
  let hadController = Boolean(sw.controller);
  updateWhileAway();
  sw.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    onNewVersion();
  });

  const register = () => {
    sw.register('/sw.js', { scope: '/' }).then(
      (registration: ServiceWorkerRegistration | undefined) => {
        // SENTRY-2: no registration, nothing to keep fresh.
        if (!registration) return;
        watchForWaiting(registration);
        const check = () => {
          if (navigator.onLine !== false && typeof registration.update === 'function') {
            void registration.update().then(
              () => activateWaiting(registration),
              () => undefined,
            );
          }
        };
        window.setInterval(check, CHECK_EVERY_MS);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') check();
        });
        window.addEventListener('online', check);
      },
      () => undefined,
    );
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
