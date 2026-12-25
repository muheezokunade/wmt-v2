import { useEffect, useState } from 'react';

export type Keyboard = {
  /** A phone's keyboard is up over the page. */
  up: boolean;
  /** The part of the screen still in sight, in CSS pixels, and how far it is from the top of the page. */
  height: number;
  top: number;
};

const typing = () => {
  const el = document.activeElement;
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'file', 'range'].includes(el.type));
};

/** KEYBOARD (Reviewer, #830 25 Dec): what a phone's keyboard leaves of the screen, so a row can sit right on top of it.
 *  - iPhone: the page doesn't shrink; `visualViewport` does, and may scroll (its `offsetTop`).
 *  - Android: Chrome either shrinks the page (resizes-content: `innerHeight` falls with it) or lays the keyboard over it
 *    (resizes-visual, like an iPhone). Both show as `visualViewport.height` falling below the tallest height seen.
 *  It counts as up only while a text field has the focus and at least a sixth of the screen is gone, so a browser's
 *  toolbar sliding away isn't mistaken for a keyboard. */
export function useKeyboard(): Keyboard {
  const read = (tallest: number): Keyboard => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const height = vv?.height ?? window.innerHeight;
    return { up: typing() && height < tallest * (5 / 6), height, top: vv?.offsetTop ?? 0 };
  };
  const [state, setState] = useState<Keyboard>(() => read(typeof window === 'undefined' ? 0 : window.innerHeight));
  useEffect(() => {
    const vv = window.visualViewport;
    let tallest = Math.max(window.innerHeight, vv?.height ?? 0);
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const height = vv?.height ?? window.innerHeight;
        // With nothing being typed in, the screen is all there: remember it (a turned phone changes it).
        if (!typing()) tallest = Math.max(height, window.innerHeight);
        const next = read(tallest);
        setState((old) => (old.up === next.up && old.height === next.height && old.top === next.top ? old : next));
      });
    };
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    return () => {
      cancelAnimationFrame(frame);
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
    };
  }, []);
  return state;
}

/** For a control beside a text field: a tap on it doesn't take the focus, so the keyboard stays up. */
export const keepKeyboard = { onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault() };
