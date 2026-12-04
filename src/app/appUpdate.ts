// D-16: the app updates itself. The service worker skips waiting and claims open pages (vite.config),
// but a browser only looks for a new one when a page is loaded, so an app left open (or an iPhone
// home-screen app brought back) kept the old build for days. Here we register the worker ourselves,
// ask it to check every minute and whenever the app comes back to the front, and when a new worker
// takes over we reload, unless the member is typing or recording; then a "New version ready" bar
// waits for them to tap Refresh.

const CHECK_EVERY_MS = 60_000;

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
      (registration) => {
        const check = () => {
          if (navigator.onLine !== false) void registration.update().catch(() => undefined);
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
