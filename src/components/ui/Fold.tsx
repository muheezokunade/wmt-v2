import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import s from './Fold.module.css';

/** Whether clamped words are cut off, and whether the reader opened them. Give the box data-clamped while it isn't open. */
export function useFold<T extends HTMLElement>() {
  const box = useRef<T>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const measure = () => {
    const el = box.current;
    if (el && !open) setLong(el.scrollHeight > el.clientHeight + 2);
  };
  useLayoutEffect(measure);
  useEffect(() => {
    const el = box.current;
    if (open || !el) return;
    // On a slow connection the font arrives after the words. The lines then break elsewhere while the box keeps its size.
    document.fonts?.addEventListener?.('loadingdone', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => {
      document.fonts?.removeEventListener?.('loadingdone', measure);
      observer?.disconnect();
    };
  }, [open]);
  return { box, open, long, show: () => setOpen(true) };
}

/**
 * NO-LIMITS: the feed's own fold (RANT-LINKEDIN), for a person's words anywhere else: 6 lines, then "… see more" at the end
 * of the last one opens the rest in place. It keeps the size, colour and paragraphs of where it stands. Not inside a button or
 * a link: use Cut there.
 */
export function Fold({ children }: { children: ReactNode }) {
  const { box, open, long, show } = useFold<HTMLSpanElement>();
  return (
    <span className={s.fold}>
      <span ref={box} className={s.words} data-clamped={!open || undefined} data-long={(long && !open) || undefined}>{children}</span>
      {long && !open && <button type="button" className={s.more} aria-expanded={false} onClick={show}>… see more</button>}
    </span>
  );
}

/** Words on a row that opens something: two lines, ending with … */
export const Cut = ({ children }: { children: ReactNode }) => <span className={s.cut}>{children}</span>;
