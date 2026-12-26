import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button';
import s from './Sheet.module.css';

/**
 * A bottom sheet (a centred dialog from 768px): a title, its content and one close button.
 * Escape or a tap outside closes it; focus moves to its title, stays in, and goes back where it was.
 * Drawn in a portal on document.body (Reviewer, #27, 23 Dec): a page column can be a size container (N-124), and in
 * browsers that give a size container layout containment a fixed sheet inside it would be placed against the column,
 * not the screen. React events still bubble through a portal to the page's handlers, so a tap or key in the sheet
 * stops at its edge, as HowToSheet does; Escape and Tab are handled inside first.
 * Opened from inside a native modal <dialog> (the ayah sheet), it goes in that dialog instead: outside it, the page is
 * inert and under the dialog's top layer.
 */
function sheetHost(): HTMLElement {
  const open = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].filter((d) => {
    try { return d.matches(':modal'); } catch { return false; }
  });
  return open[open.length - 1] ?? document.body;
}

export function Sheet({ title, children, onClose, closeLabel = 'Got it', instead, closeRow, aboveKeyboard = false, round = false }: {
  title: ReactNode;
  children: ReactNode;
  onClose: () => void;
  closeLabel?: string;
  /** Leaving something behind: this button goes under the closing one, which is then the strong one. */
  instead?: ReactNode;
  /**
   * GOAL-TIME (Reviewer, #830 25 Dec 17:39): a sheet with a field keeps Done in sight above the keyboard. On an iPhone the
   * page doesn't shrink for the keyboard, so the sheet sits on the visible part of the screen (visualViewport) instead.
   */
  aboveKeyboard?: boolean;
  /** GOAL-TIME (Reviewer, 25 Dec): the goal page's sheets have 18px corners on their buttons and fields. */
  round?: boolean;
  /** POST-SHEET (Reviewer, 25 Dec): the closing button the same shape as the sheet's rows (18px corners, a shade, no outline). */
  closeRow?: boolean;
}) {
  const backdrop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!aboveKeyboard || !vv) return;
    const fit = () => {
      const el = backdrop.current;
      if (!el) return;
      // Only when something covers the bottom (the keyboard): otherwise the sheet stays as it always is.
      const covered = window.innerHeight - vv.height > 80;
      el.style.top = covered ? `${vv.offsetTop}px` : '';
      el.style.height = covered ? `${vv.height}px` : '';
      el.style.bottom = covered ? 'auto' : '';
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, [aboveKeyboard]);
  const titleId = useId();
  const [host] = useState(sheetHost);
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
  return createPortal(
    <div ref={backdrop} className={s.backdrop} onClick={(e) => { e.stopPropagation(); onClose(); }} onKeyDown={(e) => e.stopPropagation()}>
      <div ref={ref} className={round ? `${s.sheet} ${s.round}` : s.sheet} role="dialog" aria-modal="true" aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
        <span className={s.handle} aria-hidden="true" />
        <h2 id={titleId} ref={heading} tabIndex={-1} className={s.title}>{title}</h2>
        <div className={s.body}>{children}</div>
        {closeRow
          ? <button type="button" className={s.closeRow} onClick={onClose}>{closeLabel}</button>
          : <Button variant={instead ? 'primary' : 'secondary'} block onClick={onClose}>{closeLabel}</Button>}
        {instead && <div className={s.instead}>{instead}</div>}
      </div>
    </div>,
    host,
  );
}
