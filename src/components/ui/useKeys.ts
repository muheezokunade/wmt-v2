import { useEffect, useState } from 'react';

/** Keys that move the focus, as opposed to typing. */
const MOVES = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/**
 * NEW-POST (Reviewer, #830 26 Dec): browsers count a text box as `:focus-visible` however it's focused, a finger included. So
 * this says whether the focus last came from the keyboard: on after a Tab or an arrow key, off at the next touch, click or pen.
 * A ring keyed on it shows for the keyboard only; the cursor and the shade stay for everyone.
 */
export function useKeys(): boolean {
  const [keys, setKeys] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (MOVES.has(e.key)) setKeys(true); };
    const pointer = () => setKeys(false);
    window.addEventListener('keydown', key, true);
    window.addEventListener('pointerdown', pointer, true);
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', pointer, true); };
  }, []);
  return keys;
}
