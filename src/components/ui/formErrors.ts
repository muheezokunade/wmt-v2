import { createContext, useContext, useRef, useState, type InputEvent, type InvalidEvent } from 'react';

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const pick: Record<string, string> = { date: 'Choose a date.', time: 'Choose a time.', month: 'Choose a month.', 'select-one': 'Choose one.', radio: 'Choose one.' };

/** What's wrong with a field, in the app's own words. The rules stay on the field itself: required, type, min, max. */
export function fieldProblem(field: Field): string {
  const { valueMissing, typeMismatch, rangeUnderflow, rangeOverflow, badInput, stepMismatch } = field.validity;
  const { min = '', max = '' } = field as HTMLInputElement;
  const number = field.type === 'number';
  if (typeMismatch && field.type === 'email') return "That doesn't look like an email address. Check it and try again.";
  if (badInput) return pick[field.type] ?? 'Enter a number.';
  if (valueMissing) return field.type === 'email' ? 'Enter your email address.' : number ? 'Enter a number.' : (pick[field.type] ?? 'Fill this in.');
  if (number && (rangeUnderflow || rangeOverflow)) return min && max ? `Enter a number from ${min} to ${max}.` : rangeUnderflow ? `Enter ${min} or more.` : `Enter ${max} or less.`;
  if (rangeUnderflow) return 'Choose a later date.';
  if (rangeOverflow) return 'Choose an earlier date.';
  if (stepMismatch) return 'Enter a whole number.';
  return 'Check this and try again.';
}

export const FormErrors = createContext<Record<string, string>>({});
export const useFieldError = (id: string): string | undefined => useContext(FormErrors)[id];
export const errorId = (id: string) => `${id}-error`;
const describedBy = (field: Field) => (field.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);

/**
 * N-08 (UX audit): the browser checks a form as before, but the app says what's wrong, under the field, in place of the
 * browser's grey bubble. Spread `form` on the <form>; every field needs an id, and <FieldError> goes under it.
 */
export function useFormErrors() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const focused = useRef(false);
  return {
    errors,
    form: {
      onInvalidCapture(event: InvalidEvent<HTMLFormElement>) {
        const field = event.target as unknown as Field;
        event.preventDefault();
        if (field.validity.customError) { // NO-LIMITS: LongText already says it, under the box.
          if (!focused.current) field.focus();
          focused.current = true;
          setTimeout(() => { focused.current = false; });
          return;
        }
        field.setAttribute('aria-invalid', 'true');
        // A field's own description stays, and comes back alone once the error is gone.
        const own = describedBy(field).filter((id) => id !== errorId(field.id));
        field.setAttribute('aria-describedby', [errorId(field.id), ...own].join(' '));
        setErrors((now) => ({ ...now, [field.id]: fieldProblem(field) }));
        // Every wrong field reports in turn; the first one takes the focus.
        if (focused.current) return;
        focused.current = true;
        setTimeout(() => { focused.current = false; });
        field.closest('details')?.setAttribute('open', '');
        field.focus();
      },
      // Not in the capture phase: a render there would come before the field's own onChange, and lose what was typed.
      onInput(event: InputEvent<HTMLFormElement>) {
        const field = event.target as unknown as Field;
        const { id } = field;
        if (!errors[id]) return;
        field.removeAttribute('aria-invalid');
        const own = describedBy(field).filter((other) => other !== errorId(id));
        if (own.length) field.setAttribute('aria-describedby', own.join(' '));
        else field.removeAttribute('aria-describedby');
        setErrors((now) => Object.fromEntries(Object.entries(now).filter(([key]) => key !== id)));
      },
    },
  };
}
