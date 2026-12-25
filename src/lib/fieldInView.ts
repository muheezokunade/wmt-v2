/**
 * FIELD-IN-VIEW (Reviewer, #830, 24 Dec): on a short screen the browser brings a field reached with the keyboard into view,
 * but takes no notice of what is pinned over the page: the header at the top, a Save or Send bar at the foot. Shift+Tab
 * could stop on a field under the header, and a line being typed could sit under the Save bar. This keeps the field, or
 * the line being typed at its end, clear of both, on every page.
 */
const MARGIN = 8;

const isPinned = (el: Element) => {
  const { position } = getComputedStyle(el);
  return position === 'sticky' || position === 'fixed';
};

/** The fixed or stuck thing the field is, or is in (a sheet, the header, a Save bar), if any. */
function pinnedHome(field: Element): HTMLElement | null {
  for (let p: HTMLElement | null = field as HTMLElement; p && p !== document.body; p = p.parentElement) if (isPinned(p)) return p;
  return null;
}

/**
 * The pinned things that could cover this field, found once while it has the focus (each key typed only measures them).
 * In a sheet or a bar, only what is pinned inside that same thing: the page's tab bar under a sheet covers nothing in it.
 */
let pinned: { field: Element; home: HTMLElement | null; bars: HTMLElement[] } | null = null;
function pinnedOver(field: Element): { home: HTMLElement | null; bars: HTMLElement[] } {
  if (pinned?.field === field) return pinned;
  const home = pinnedHome(field);
  const bars = [...(home ?? document.body).querySelectorAll<HTMLElement>('*')].filter((el) => !el.contains(field) && isPinned(el));
  pinned = { field, home, bars };
  return pinned;
}

/**
 * The box that scrolls the field: the nearest one that can scroll, or the page. In a sheet or a bar, only one inside it;
 * with none there, nothing scrolls, so the page behind a sheet never moves.
 */
function scroller(field: Element, home: HTMLElement | null): Element | null {
  for (let p = field.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if ((overflowY === 'auto' || overflowY === 'scroll') && p.scrollHeight > p.clientHeight) return p;
    if (p === home) return null;
  }
  return home ? null : document.scrollingElement ?? document.documentElement;
}

/** The space the scroller shows, less what is pinned at its top and its foot: from `top` to `bottom`. */
function clearSpace(box: Element, bars: HTMLElement[]): { top: number; bottom: number } {
  const page = box === document.scrollingElement || box === document.documentElement;
  const b = page ? null : box.getBoundingClientRect();
  const lo = Math.max(0, b?.top ?? 0);
  const hi = Math.min(window.innerHeight, b?.bottom ?? window.innerHeight);
  const mid = (lo + hi) / 2;
  const wide = Math.min(window.innerWidth, b?.width ?? window.innerWidth) / 3; // narrower: a side menu or a badge, not a bar
  let top = lo;
  let bottom = hi;
  for (const el of bars) {
    if (el.offsetHeight === 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width < wide) continue;
    if (r.top <= lo + 1 && r.bottom > top && r.bottom < mid) top = r.bottom;
    else if (r.bottom >= hi - 1 && r.top < bottom && r.top > mid) bottom = r.top;
  }
  return { top, bottom };
}

function bringClear(field: HTMLElement, atEnd: boolean): void {
  const { home, bars } = pinnedOver(field);
  const box = scroller(field, home);
  if (!box) return;
  const { top, bottom } = clearSpace(box, bars);
  const r = field.getBoundingClientRect();
  const room = bottom - top - 2 * MARGIN;
  let by = 0;
  if (atEnd) {
    // Typing at the end: its end, where the line being typed is, above the bar.
    if (r.bottom > bottom - MARGIN) by = r.bottom - (bottom - MARGIN);
    else if (r.height <= room && r.top < top + MARGIN) by = r.top - (top + MARGIN);
  } else if (r.height > room) {
    // Taller than the space: its start, under the header.
    by = r.top - (top + MARGIN);
  } else if (r.top < top + MARGIN) by = r.top - (top + MARGIN);
  else if (r.bottom > bottom - MARGIN) by = r.bottom - (bottom - MARGIN);
  if (Math.abs(by) >= 1) box.scrollBy({ top: by });
}

const isField = (el: EventTarget | null): el is HTMLElement =>
  el instanceof HTMLElement && el.matches('input, textarea, select, button, a[href], [tabindex]:not([tabindex="-1"])');
const typingAtEnd = (el: HTMLElement) =>
  el instanceof HTMLTextAreaElement && el.selectionEnd === el.value.length;

/** The field that has the focus now, kept clear: for the Tab or the typing that loaded the keeper (fieldInViewStart.ts). */
export function keepClearNow(typing: boolean): void {
  const field = document.activeElement;
  if (!isField(field)) return;
  if (typing && !(field instanceof HTMLTextAreaElement && typingAtEnd(field))) return;
  bringClear(field, typing);
}

export function keepFieldsInView(keyboardAlready = false): void {
  let keyboard = keyboardAlready;
  document.addEventListener('keydown', (e) => { if (e.key === 'Tab') keyboard = true; }, true);
  document.addEventListener('pointerdown', () => { keyboard = false; }, true);
  document.addEventListener('focusout', () => { pinned = null; });
  // Reached with Tab or Shift+Tab: after the browser has scrolled it, move it clear of what's pinned.
  document.addEventListener('focusin', (e) => {
    if (!keyboard || !isField(e.target)) return;
    const field = e.target;
    requestAnimationFrame(() => { if (document.activeElement === field) bringClear(field, false); });
  });
  // A box that grows while they type at its end: the new line stays above the Save bar.
  document.addEventListener('input', (e) => {
    const field = e.target;
    if (!(field instanceof HTMLTextAreaElement) || !typingAtEnd(field)) return;
    requestAnimationFrame(() => { if (document.activeElement === field) bringClear(field, true); });
  });
}
