import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { CoachAsk } from '../../lib/coachPanel';
import { useRoom } from '../../lib/coachPanel';
import { Coach } from './Coach';
import { CoachFrame } from './CoachParts';
import s from './CoachPanel.module.css';

/**
 * COACH-BUTTON: the coach over the page they're on. A tall sheet on a phone; a small window beside the page where there's
 * room, and there the page still works. Put away, it's only hidden: their words and an answer on its way are kept.
 */
export function CoachPanel({ ask, onClose, onAnswer }: { ask: CoachAsk | null; onClose: () => void; onAnswer: () => void }) {
  const room = useRoom();
  const box = useRef<HTMLDivElement>(null);
  const shown = ask !== null;
  // What it was last opened for, so nothing changes under them as it closes.
  const last = useRef<CoachAsk>({});
  if (ask) last.current = ask;

  useEffect(() => {
    if (!shown) return;
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    // Back to what opened it, once it's there again. The button hides while the coach is open, so it's looked up.
    return () => {
      window.setTimeout(() => {
        const there = before && before !== document.body && !box.current?.contains(before) && before.getClientRects().length > 0;
        (there ? before : document.querySelector<HTMLElement>('[data-coach-button]'))?.focus({ preventScroll: true });
      });
    };
  }, [shown]);
  // The phone's keyboard covers the foot of the page without making it shorter: the sheet stays in what can be seen.
  useEffect(() => {
    const view = window.visualViewport;
    if (!shown || !view) return;
    const fit = () => {
      box.current?.parentElement?.style.setProperty('--seen', `${view.height}px`);
      box.current?.parentElement?.style.setProperty('--seen-from', `${view.offsetTop}px`);
    };
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => { view.removeEventListener('resize', fit); view.removeEventListener('scroll', fit); };
  }, [shown]);
  // The page behind doesn't move under their finger.
  useEffect(() => {
    if (!shown || room) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => { root.style.overflow = before; };
  }, [shown, room]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
    if (e.key !== 'Tab' || room) return;
    const items = [...(box.current?.querySelectorAll<HTMLElement>(':is(button, input, select, textarea):not(:disabled), a[href]') ?? [])]
      .filter((el) => !el.checkVisibility || el.checkVisibility({ visibilityProperty: true }));   // one that can't be seen is no stop
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.shiftKey ? i > 0 : i > -1 && i < items.length - 1) return;
    e.preventDefault();
    items[e.shiftKey ? items.length - 1 : 0]?.focus();
  }
  // Put away it's no dialog: the app takes a new version by itself only while none is open (appUpdate.ts).
  return createPortal(
    <div className={room ? s.beside : s.over} data-coach-panel="" hidden={!shown} onClick={room ? undefined : onClose}>
      <div ref={box} className={s.box} role={shown ? 'dialog' : undefined} aria-modal={(shown && !room) || undefined} aria-label="Plan with me" tabIndex={-1} onClick={(e) => {
        e.stopPropagation();
        // A way out of the coach, to the goal editor or Goals: the page they went to is what they want to see.
        if (room && (e.target as Element).closest('a[href^="/"]')) onClose();
      }} onKeyDown={onKeyDown}>
        <CoachFrame.Provider value={{ shown, close: onClose, answered: onAnswer }}>
          <Coach month={last.current.month} plan={last.current.plan} />
        </CoachFrame.Provider>
      </div>
    </div>,
    document.body,
  );
}
