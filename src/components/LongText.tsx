import { forwardRef, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { overLong, overLongLine } from '../lib/longWords';
import { FieldError } from './ui';

/** Keeps a textarea as tall as its words (one line stays one line until it wraps). Its own max-height, if any, still holds. */
export function useGrow(ref: { current: HTMLTextAreaElement | null }, words: unknown, on = true) {
  const fit = () => {
    const el = ref.current;
    // With no width for a moment every word is a line of its own, and the box stayed thousands of pixels tall.
    if (!on || !el?.clientWidth) return;
    el.style.height = 'auto';
    // scrollHeight has no border in it, and the box's height has.
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  };
  useLayoutEffect(fit, [words, on]);
  // The words wrap again when our font replaces the phone's own, and when the phone is turned.
  useEffect(() => {
    if (!on) return;
    const fonts = document.fonts as FontFaceSet | undefined;
    window.addEventListener('resize', fit);
    fonts?.addEventListener?.('loadingdone', fit);
    void fonts?.ready?.then(fit);
    // Safari can call the fonts ready before it has asked for this one, so ask for it by name.
    const own = ref.current && getComputedStyle(ref.current).font;
    if (own) void fonts?.load?.(own).then(fit, () => undefined);
    return () => { window.removeEventListener('resize', fit); fonts?.removeEventListener?.('loadingdone', fit); };
  }, [on]);
}

export function GrowingText(props: ComponentProps<'textarea'>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useGrow(ref, props.value);
  return <textarea ref={ref} {...props} />;
}

type Props = Omit<ComponentProps<'textarea'>, 'maxLength' | 'ref'> & { /** One line that grows with the words. */ grow?: boolean };

/**
 * NO-LIMITS: a box for a person's own words. No small limit and no counter. Past the one high ceiling it says so under the
 * box, keeps every word, and stops its form from sending. A button that isn't its form's own checks overLong() itself.
 */
export const LongText = forwardRef<HTMLTextAreaElement, Props>(function LongText({ grow = false, onChange, ...props }, given) {
  const box = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(given, () => box.current!);
  const [typed, setTyped] = useState(props.defaultValue);
  const words = String(props.value ?? typed ?? '');
  const over = overLong(words);
  const said = useId();
  useGrow(box, words, grow);
  useEffect(() => { box.current?.setCustomValidity(over ? overLongLine(over) : ''); }, [over]);
  return (
    <>
      <textarea {...props} ref={box} style={grow ? { minHeight: 48, resize: 'none', overflow: 'hidden', ...props.style } : props.style} rows={props.rows ?? (grow ? 1 : undefined)}
        onChange={(event) => { if (props.value === undefined) setTyped(event.target.value); onChange?.(event); }}
        aria-invalid={over ? true : props['aria-invalid']}
        aria-describedby={over ? [said, props['aria-describedby']].filter(Boolean).join(' ') : props['aria-describedby']} />
      <FieldError id={said}>{over ? overLongLine(over) : null}</FieldError>
    </>
  );
});
