/**
 * FIELD-IN-VIEW (Reviewer, #830, 24 Dec): on a short screen the browser brings a field reached with the keyboard into view,
 * but takes no notice of what is pinned over the page: the header at the top, a Save or Send bar at the foot. Shift+Tab
 * could stop on a field under the header, and a line being typed could sit under the Save bar. This keeps the field, or
 * the line being typed at its end, clear of both, on every page.
 */
const MARGIN = 8;

/** The pinned things that could cover this field, found once while it has the focus (each key typed only measures them). */
let pinned: { field: Element; bars: HTMLElement[] } | null = null;
function pinnedOver(field: Element): HTMLElement[] {
  if (pinned?.field === field) return pinned.bars;
  const bars = [...document.querySelectorAll<HTMLElement>('body *')].filter((el) => {
    if (el.contains(field)) return false;
    const position = getComputedStyle(el).position;
    return position === 'sticky' || position === 'fixed';
  });
  pinned = { field, bars };
  return bars;
}

/** What is pinned over the page right now, as the space it leaves: from `top` to `bottom`. */
function clearSpace(field: Element): { top: number; bottom: number } {
  let top = 0;
  let bottom = window.innerHeight;
  for (const el of pinnedOver(field)) {
    if (el.offsetHeight === 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width < window.innerWidth / 3) continue; // a side menu or a small badge, not a bar across the page
    if (r.top <= 1 && r.bottom > top && r.bottom < window.innerHeight / 2) top = r.bottom;
    else if (r.bottom >= window.innerHeight - 1 && r.top < bottom && r.top > window.innerHeight / 2) bottom = r.top;
  }
  return { top, bottom };
}

function scroller(el: Element): Element {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if ((overflowY === 'auto' || overflowY === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return document.scrollingElement ?? document.documentElement;
}

function bringClear(field: HTMLElement, atEnd: boolean): void {
  const { top, bottom } = clearSpace(field);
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
  if (Math.abs(by) >= 1) scroller(field).scrollBy({ top: by });
}

const isField = (el: EventTarget | null): el is HTMLElement =>
  el instanceof HTMLElement && el.matches('input, textarea, select, button, a[href], [tabindex]:not([tabindex="-1"])');
const typingAtEnd = (el: HTMLElement) =>
  el instanceof HTMLTextAreaElement && el.selectionEnd === el.value.length;

export function keepFieldsInView(): void {
  let keyboard = false;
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
