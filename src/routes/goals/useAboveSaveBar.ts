import { useCallback, useRef, type RefObject } from 'react';

/**
 * The ref for the Save bar pinned over a form's foot. It tells the form how tall the bar is (--save-bar): with problems
 * listed, or at large text, it's several times its usual height, and a field reached with Tab has to stop above it. A field
 * in use when the bar grows is brought back into view, and problems too long to show whole can be scrolled by keyboard.
 */
export function useAboveSaveBar(form: RefObject<HTMLElement | null>) {
  const stop = useRef<(() => void) | null>(null);
  return useCallback((bar: HTMLElement | null) => {
    stop.current?.();
    stop.current = null;
    if (!bar || typeof ResizeObserver === 'undefined') return;
    const showField = () => {
      const field = document.activeElement;
      if (field && form.current?.contains(field) && field.getBoundingClientRect().bottom > bar.getBoundingClientRect().top) field.scrollIntoView({ block: 'nearest' });
    };
    let was = 0;
    const observer = new ResizeObserver(() => {
      const problems = bar.querySelector<HTMLElement>('[role="alert"]');
      if (problems && problems.scrollHeight > problems.clientHeight + 1) problems.tabIndex = 0;
      else problems?.removeAttribute('tabindex');
      const height = Math.ceil(bar.getBoundingClientRect().height);
      form.current?.style.setProperty('--save-bar', `${height}px`);
      if (height > was) showField();
      was = height;
    });
    observer.observe(bar);
    // Browsers bring only the cursor of a many-line box into view, and take no notice of the bar for that.
    const focused = (e: FocusEvent) => { if (e.target instanceof HTMLTextAreaElement) showField(); };
    document.addEventListener('focusin', focused);
    stop.current = () => { observer.disconnect(); document.removeEventListener('focusin', focused); };
  }, [form]);
}
