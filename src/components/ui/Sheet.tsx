import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Button } from './Button';
import s from './Sheet.module.css';

/**
 * A bottom sheet (a centred dialog from 768px): a title, its content and one close button.
 * Escape or a tap outside closes it; focus moves to its title, stays in, and goes back where it was.
 */
export function Sheet({ title, children, onClose, closeLabel = 'Got it', instead }: {
  title: ReactNode;
  children: ReactNode;
  onClose: () => void;
  closeLabel?: string;
  /** Leaving something behind: this button goes under the closing one, which is then the strong one. */
  instead?: ReactNode;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    // The title, not the first button (M-08): that can be switched off, and then focus stayed on the page behind.
    heading.current?.focus();
    return () => before?.focus?.();
  }, []);
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = [...(ref.current?.querySelectorAll<HTMLElement>(':is(button, input, select, textarea):not(:disabled), a[href]') ?? [])];
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1;
    e.preventDefault();
    items[next]?.focus();
  }
  return (
    <div className={s.backdrop} onClick={onClose}>
      <div ref={ref} className={s.sheet} role="dialog" aria-modal="true" aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
        <span className={s.handle} aria-hidden="true" />
        <h2 id={titleId} ref={heading} tabIndex={-1} className={s.title}>{title}</h2>
        <div className={s.body}>{children}</div>
        <Button variant={instead ? 'primary' : 'secondary'} block onClick={onClose}>{closeLabel}</Button>
        {instead && <div className={s.instead}>{instead}</div>}
      </div>
    </div>
  );
}
