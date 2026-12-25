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
 *  `fresh` (SAFARI-IMPORT): a stored file is broken, so first drop the service worker and its stored copies, and only when WMT
 *  answers: with no line, she'd lose the offline app and get nothing back. Only ever on her tap, never by itself (#690). */
export async function openAfresh(path?: string, open: (path?: string) => void = (to) => (to ? window.location.assign(to) : window.location.reload()),
  fresh = false, drop: () => Promise<void> = dropStoredCopies): Promise<boolean> {
  if (fresh) {
    if ((await askServer()) === 'none') return false;
    await drop();
    open(path);
    return true;
  }
  // The installed app opens from the phone itself, line or no line.
  if (!navigator.serviceWorker?.controller && (await askServer()) === 'none') return false;
  open(path);
  return true;
}

/** The service worker and every copy it stored. The next page comes from WMT itself; a new worker installs as on a first visit.
 *  Kept recordings and the offline queue live in IndexedDB and localStorage, not here, so they stay. */
export async function dropStoredCopies(): Promise<void> {
  const give = <T>(work: Promise<T>) => Promise.race([work.catch(() => undefined), new Promise((done) => window.setTimeout(done, 4000))]);
  await give((async () => {
    const registrations = await navigator.serviceWorker?.getRegistrations?.() ?? [];
    await Promise.all(registrations.map((r) => r.unregister()));
  })());
  if (typeof caches !== 'undefined') await give((async () => { await Promise.all((await caches.keys()).map((name) => caches.delete(name))); })());
}
