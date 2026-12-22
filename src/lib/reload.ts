/**
 * BOOT-RECOVERY (#27, 22 Dec): the one place that decides whether the app may reload itself. It may when:
 *   - she's online (offline, a reload only shows the browser's own error page: SESS-01),
 *   - nothing would be lost (not typing, recording, or holding a voice note she hasn't sent), and
 *   - it hasn't done so in the last two minutes, whatever the reason was.
 * Her own tap on "Try again" or "Refresh" always reloads.
 * index.html keeps the same rule for the time before this file has loaded, with the same note of the last reload
 * (reload.test.ts checks that they agree).
 */
export const RELOADED = 'wmt.reloadedForNewVersion';
export const RELOAD_EVERY_MS = 120_000;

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

/** Reloads if that's allowed now, and says whether it did. */
export function reloadIfAllowed(reload: () => void = () => window.location.reload(), busy: () => boolean = () => isBusy()): boolean {
  if (navigator.onLine === false || busy()) return false;
  try {
    if (Date.now() - Number(window.sessionStorage.getItem(RELOADED) ?? 0) < RELOAD_EVERY_MS) return false;
    window.sessionStorage.setItem(RELOADED, String(Date.now()));
  } catch {
    // Storage blocked: with no note of the last reload it could go on for ever, so it's hers to do.
    return false;
  }
  reload();
  return true;
}
