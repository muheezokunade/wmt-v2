import { useEffect, useId, useRef, useState, type FormEvent, type InputEvent, type ReactNode } from 'react';
import { Button, FieldError, FieldHelp, FormErrors, errorId, useFieldError, useFormErrors } from '../../components/ui';
import { FieldProblem } from '../../lib/money';
import s from './Money.module.css';

export function MoneyField({ label, help, children }: { label: string; help?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  const problem = useFieldError(id);
  return <div className={s.field}>
    <FieldHelp label={<label htmlFor={id}>{label}</label>} help={help} />
    {children(id)}
    <FieldError id={errorId(id)}>{problem}</FieldError>
  </div>;
}

export function MoneyForm({ children, button, onSave, confirmation = 'Saved.', secondary }: {
  children: ReactNode; button: string; secondary?: boolean; confirmation?: string | null; onSave: (data: FormData) => Promise<void> | void;
}) {
  const [posting, setPosting] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const problemId = useId();
  // The field the problem is about: named in the message, marked, and given the cursor.
  const wrong = useRef<HTMLInputElement | null>(null);
  const settle = () => {
    wrong.current?.removeAttribute('aria-invalid');
    wrong.current?.removeAttribute('aria-describedby');
    wrong.current = null;
  };
  useEffect(() => { if (error && !posting) wrong.current?.focus(); }, [error, posting]);
  const { errors, form } = useFormErrors();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = event.currentTarget.elements;
    const data = new FormData(event.currentTarget);
    settle();
    setPosting(true);
    setError('');
    setSaved(false);
    try {
      await onSave(data);
      setSaved(true);
    } catch (e) {
      const field = e instanceof FieldProblem ? fields.namedItem(e.field) : null;
      const name = field instanceof HTMLInputElement ? field.labels?.[0]?.textContent : null;
      if (field instanceof HTMLInputElement) {
        wrong.current = field;
        field.setAttribute('aria-invalid', 'true');
        field.setAttribute('aria-describedby', problemId);
      }
      setError(e instanceof Error ? (name ? name + ': ' + e.message.charAt(0).toLowerCase() + e.message.slice(1) : e.message) : 'Could not save. Check your entries and try again.');
    } finally {
      setPosting(false);
    }
  }
  return <form className={s.form} onSubmit={submit} {...form} onInput={(event: InputEvent<HTMLFormElement>) => { form.onInput(event); if (event.target === wrong.current) { settle(); setError(''); } }}>
    <fieldset disabled={posting}>
      <FormErrors.Provider value={errors}>{children}</FormErrors.Provider>
      <Button type="submit" block variant={secondary ? 'secondary' : 'primary'}>{posting ? 'Saving…' : button}</Button>
    </fieldset>
    {saved && confirmation && <p role="status">{confirmation}</p>}
    {error && <p role="alert" id={problemId}>{error}</p>}
  </form>;
}
