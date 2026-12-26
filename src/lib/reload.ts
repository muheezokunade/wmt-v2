/**
 * NO-SELF-RELOAD (Muheez): with a screen up, the app never reloads itself because something didn't load. It says what
 * happened and waits for a tap. Even then it first asks whether WMT answers: a phone can say it's online with no line at
 * all, and a reload would swap the app for the browser's own error page (#27, 23 Dec).
 * Before any screen is up, index.html has the same check, and may reload once in two minutes.
 */

let holds = 0;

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

export function isTextField(el: HTMLElement): boolean {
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

/** What our server says now: 'none' (no answer: her line, or ours), 'same' (the version she has) or 'new'. */
export type Answer = 'none' | 'same' | 'new';
const ASK_FOR_MS = 8000;

/** Asks past the browser's cache, and past the offline copy (an address with a query isn't in it). index.html asks the same way. */
export async function askServer(ms = ASK_FOR_MS): Promise<Answer> {
  if (navigator.onLine === false) return 'none';
  const late = new AbortController();
  const timer = window.setTimeout(() => late.abort(), ms);
  try {
    const answer = await fetch(`/?asked=${Date.now()}`, { cache: 'no-store', signal: late.signal });
    if (!answer.ok) return 'none';
    const page = await answer.text();
    const mine = document.querySelector('script[type="module"][src]')?.getAttribute('src');
    return !mine || page.includes(mine) ? 'same' : 'new';
  } catch {
    return 'none';
  } finally {
    window.clearTimeout(timer);
  }
}

/** Opens a page of the app afresh (this one, unless another is given), if there is something to open it from. Says whether it did.
 *  `fresh` (SAFARI-IMPORT): a stored file is broken, so first mend the stored copies (mendStoredCopies), and only when WMT
 *  answers: with no line, there is nothing to mend them from. Only ever on her tap, never by itself (#690). */
export async function openAfresh(path?: string, open: (path?: string) => void = (to) => (to ? window.location.assign(to) : window.location.reload()),
  fresh = false, mend: () => Promise<void> = () => mendStoredCopies()): Promise<boolean> {
  if (fresh) {
    if ((await askServer()) === 'none') return false;
    await mend();
    open(path);
    return true;
  }
  // The installed app opens from the phone itself, line or no line.
  if (!navigator.serviceWorker?.controller && (await askServer()) === 'none') return false;
  open(path);
  return true;
}

/** A copy worth keeping: answered, not a page in its place, and not empty. */
export async function goodCopy(response: Response): Promise<boolean> {
  if (!response.ok || (response.headers.get('content-type') ?? '').includes('text/html')) return false;
  try { return (await response.clone().arrayBuffer()).byteLength > 0; } catch { return false; }
}

/**
 * SAFARI-IMPORT (Reviewer, #830 26 Dec): mends the service worker's stored copies of the app's files, keeping the worker (and with
 * it the phone's push subscription, which nothing would make again). Deleted: the /assets/ files this page asked for (the broken
 * one is always among them) and any other stored /assets/ copy that is empty or a page in its place. Good copies stay: Workbox
 * stores a missing file again only when the next version installs, so they are her offline app. The deleted page files are
 * fetched again with `cache: 'reload'`, past the browser's own year-long cache (an empty answer kept there could be how the bad
 * copy got in), and the deleted copy lets the request past the worker. An answer is stored only if goodCopy says so. Within `ms`;
 * whatever isn't mended stays deleted and comes from the network when it's next asked for.
 */
export async function mendStoredCopies(ms = 8000, asked: () => string[] = pageFiles, store: CacheStorage | undefined = typeof caches === 'undefined' ? undefined : caches): Promise<void> {
  if (!store) return;
  const until = Date.now() + ms;
  const mine = new Set(asked());
  const homes = new Map<string, Cache>();
  for (const name of await store.keys()) {
    const cache = await store.open(name);
    for (const request of await cache.keys()) {
      if (!new URL(request.url).pathname.startsWith('/assets/')) continue;
      if (!mine.has(request.url)) {
        const copy = await cache.match(request);
        if (copy && (await goodCopy(copy))) continue;
      }
      homes.set(request.url, cache);
      await cache.delete(request);
    }
  }
  for (const url of mine) {
    const cache = homes.get(url);
    if (!cache || Date.now() > until) continue;
    const late = new AbortController();
    const timer = window.setTimeout(() => late.abort(), Math.max(0, until - Date.now()));
    try {
      const answer = await fetch(url, { cache: 'reload', signal: late.signal });
      if (await goodCopy(answer)) await cache.put(url, answer);
    } catch { /* Left deleted: it comes from the network next time. */ } finally {
      window.clearTimeout(timer);
    }
  }
}

/** The app's own files this page asked for, in the order it asked. */
function pageFiles(): string[] {
  const urls = (performance.getEntriesByType?.('resource') ?? []).map((entry) => entry.name)
    .filter((name) => { try { const url = new URL(name); return url.origin === location.origin && url.pathname.startsWith('/assets/'); } catch { return false; } });
  return [...new Set(urls)];
}
