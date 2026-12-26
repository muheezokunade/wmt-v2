import { useState, type ComponentProps } from 'react';
import { FieldError } from '../../components/ui';
import { wholeNumber, withCommas } from '../../lib/goals';
import s from './Goals.module.css';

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
