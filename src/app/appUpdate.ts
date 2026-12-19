// D-16: the app updates itself. The service worker skips waiting and claims open pages (vite.config),
// but a browser only looks for a new one when a page is loaded, so an app left open (or an iPhone
// home-screen app brought back) kept the old build for days. A worker built before skipWaiting was
// set waits for a SKIP_WAITING message instead, so we also send that to any waiting worker. Here we register the worker ourselves,
// ask it to check every minute and whenever the app comes back to the front, and when a new worker
// takes over we reload, unless the member is typing or recording; then a "New version ready" bar
// waits for them to tap Refresh.

// D-16 (audit, 6 Dec): every 30s, so a new deploy is picked up within a minute even counting the install.
const CHECK_EVERY_MS = 30_000;

let ready = false;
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

/** Typing into a field, or recording: a reload now would lose their work. */
export function isBusy(doc: Document = document): boolean {
  if (holds > 0) return true;
  const el = doc.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'image'].includes(type);
  }
  return false;
}

export function updateReady(): boolean {
  return ready;
}

export function subscribeUpdate(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A new version has taken over: reload now if that's safe, else show the bar. */
export function onNewVersion(reload: () => void = () => window.location.reload(), busy: () => boolean = () => isBusy()): void {
  if (busy()) {
    ready = true;
    notify();
  } else {
    reload();
  }
}

type Registration = Pick<ServiceWorkerRegistration, 'waiting' | 'installing' | 'addEventListener'>;

/**
 * A new worker is installed and waiting: tell it to take over (controllerchange then reloads).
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
