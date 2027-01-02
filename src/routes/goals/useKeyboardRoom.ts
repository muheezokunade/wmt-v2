import { useEffect, type RefObject } from 'react';

/**
 * The phone's keyboard covers the foot of a page without making it shorter. This tells the page how much is covered
 * (--keys), so its pinned bar stands on the keyboard, and brings the field they're in back above that bar.
 */
export function useKeyboardRoom(page: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    let was = 0;
    const fit = () => {
      const box = page.current;
      if (!box) return;
      // Pinched in, the page is only closer: nothing covers it.
      const covered = view.scale > 1.05 ? 0 : Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop));
      const keys = covered > 120 ? covered : 0; // less than that is the browser's own bar
      box.style.setProperty('--keys', `${keys}px`);
      box.toggleAttribute('data-keys', keys > 0);
      if (keys > was && box.contains(document.activeElement)) (document.activeElement as HTMLElement).scrollIntoView?.({ block: 'nearest' });
      was = keys;
    };
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => { view.removeEventListener('resize', fit); view.removeEventListener('scroll', fit); };
  }, [page]);
}
