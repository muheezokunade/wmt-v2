import { useSyncExternalStore } from 'react';

/**
 * TH-01: where a screen's top section ends, for the sky photo behind it in Dawn and Dusk.
 * Put `ref={skyEnd}` and `data-sky-end=""` on that section. looks.css keeps room for the skyline under its content, and
 * the sky stops at its bottom edge, so the first card always starts below the skyline, at any text size.
 * TABLET: inside a `data-sky-panel`, a tablet draws the sky in the panel instead of across the page.
 */
let stop: (() => void) | undefined;

export function skyEnd(el: HTMLElement | null): void {
  stop?.();
  stop = undefined;
  if (!el) return;
  const root = document.documentElement;
  const page = el.closest('[data-wmt-app-main]') ?? document.getElementById('root') ?? document.body;
  const panel = el.closest('[data-sky-panel]');
  const measure = () => {
    // looks.css says when the panel carries the sky: on a tablet, in Dawn and Dusk.
    const carries = panel && getComputedStyle(panel).getPropertyValue('--look-sky-in-panel').trim() === '1';
    const area = (carries ? panel : page).getBoundingClientRect();
    const height = el.getBoundingClientRect().bottom - area.top;
    if (height <= 0) return;
    root.style.setProperty('--look-sky-height', `${Math.round(height)}px`);
    // The photo is as wide as the page, so how far it moves down depends on that (looks.css). Where looks.css keeps it at
    // the column's 600px on a wider page, it says so.
    const width = !carries && getComputedStyle(page).getPropertyValue('--look-sky-column').trim() === '1' ? Math.min(area.width, 600) : area.width;
    // The rooftops sit 50px above the sky's end, unless the page says otherwise (Today on a phone, M-13: its band is
    // shorter, so the photo goes lower and the minaret stays under the stats' words).
    const lift = Number.parseFloat(getComputedStyle(page).getPropertyValue('--look-sky-lift')) || 50;
    root.style.setProperty('--look-sky-drop', `${Math.max(0, Math.round(width * 0.2667 - lift))}px`);
  };
  measure();
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
  observer?.observe(el);
  observer?.observe(page);
  stop = () => {
    observer?.disconnect();
    root.style.removeProperty('--look-sky-height');
    root.style.removeProperty('--look-sky-drop');
  };
}

const shown = () => {
  const look = document.documentElement.dataset.look;
  return look === 'dawn' || look === 'dusk' ? look : null;
};
function subscribe(update: () => void) {
  const observer = new MutationObserver(update);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-look'] });
  return () => observer.disconnect();
}

/** 'dawn' or 'dusk' while one of them shows, null in Plain: for the few places where the pictures differ from Plain in more than style. */
export function useThemed(): 'dawn' | 'dusk' | null {
  return useSyncExternalStore(subscribe, shown, () => null);
}
