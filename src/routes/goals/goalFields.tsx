import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { FieldError } from '../../components/ui';
import { wholeNumber, withCommas, type Pillar } from '../../lib/goals';
import s from './Goals.module.css';

/** A textarea as tall as its words (the goal stays one line until it wraps). */
export function GrowingText(props: ComponentProps<'textarea'>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const el = ref.current;
    // With no width for a moment every word is a line of its own, and the box stayed thousands of pixels tall.
    if (!el?.clientWidth) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };
  useLayoutEffect(fit, [props.value]);
  // The words wrap again when our font replaces the phone's own, and when the phone is turned.
  useEffect(() => {
    const fonts = document.fonts as FontFaceSet | undefined;
    window.addEventListener('resize', fit);
    fonts?.addEventListener?.('loadingdone', fit);
    void fonts?.ready?.then(fit);
    // Safari can call the fonts ready before it has asked for this one, so ask for it by name.
    const own = ref.current && getComputedStyle(ref.current).font;
    if (own) void fonts?.load?.(own).then(fit, () => undefined);
    return () => { window.removeEventListener('resize', fit); fonts?.removeEventListener?.('loadingdone', fit); };
  }, []);
  return <textarea ref={ref} {...props} />;
}

/**
 * BIG-NUMBERS: a number of what they count. What's typed stays as it was typed, with its thousands marked, and a line under
 * the field says when it can't be used. `value` is 0 while there's none, or it isn't a whole number.
 */
export function NumberField({ id, top, value, onChange, className, empty = 0, ...props }: Omit<ComponentProps<'input'>, 'value' | 'onChange'> & {
  id: string; top: number; value: number; onChange: (value: number) => void; /** What an empty field goes back to when it's left. */ empty?: number;
}) {
  const [typed, setTyped] = useState('');
  // Changed from outside (the two buttons, Start again), the number wins over what was typed before.
  const shown = wholeNumber(typed) === value ? typed : value ? withCommas(value) : '';
  const grouped = (text: string) => (/^[\d,]*\d[\d,]*$/.test(text) ? withCommas(wholeNumber(text)) : text);
  const problem = /\.\d/.test(shown) ? 'Whole numbers only' : value > top ? `Up to ${withCommas(top)}` : null;
  return (
    <>
      <input {...props} id={id} className={className} inputMode="numeric" autoComplete="off" maxLength={15} value={shown}
        aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${id}-problem` : undefined}
        onChange={(e) => {
          const { value: text, selectionStart } = e.target;
          const kept = text.replace(/[^\d.,]/g, '');
          // Only at the end: rewriting the middle of a number would move where they're typing.
          setTyped(selectionStart === text.length ? grouped(kept) : kept);
          onChange(wholeNumber(kept));
        }}
        onBlur={() => {
          const none = !value && !problem;
          setTyped(none ? '' : grouped(shown));
          if (none && empty) onChange(empty);
        }} />
      <div className={s.numberProblem} role="status"><FieldError id={`${id}-problem`}>{problem}</FieldError></div>
    </>
  );
}

export function PillarIcon({ pillar, size = 18 }: { pillar: Pillar; size?: number }) {
  const path = {
    faith: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />,
    health: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" />,
    learning: <><path d="M3 5.5c3-1 6-1 9 1 3-2 6-2 9-1v13c-3-1-6-1-9 1-3-2-6-2-9-1Z" /><path d="M12 6.5v13" /></>,
    work: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 12h18" /></>,
  }[pillar];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {path}
    </svg>
  );
}
