import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button, FieldError, FieldHelp, FormErrors, errorId, useFieldError, useFormErrors } from '../../components/ui';
import s from './Money.module.css';

export function MoneyField({ label, help, children }: { label: string; help: string; children: (id: string) => ReactNode }) {
  const id = useId();
  const problem = useFieldError(id);
  return <div className={s.field}>
    <FieldHelp label={<label htmlFor={id}>{label}</label>} help={help} />
    {children(id)}
    <FieldError id={errorId(id)}>{problem}</FieldError>
  </div>;
}

export function MoneyForm({ children, button, onSave, confirmation = 'Saved.' }: {
  children: ReactNode; button: string; confirmation?: string | null; onSave: (data: FormData) => Promise<void> | void;
}) {
  const [posting, setPosting] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const { errors, form } = useFormErrors();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPosting(true);
    setError('');
    setSaved(false);
    try {
      await onSave(data);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Check your entries and try again.');
    } finally {
      setPosting(false);
    }
  }
  return <form className={s.form} onSubmit={submit} {...form}>
    <fieldset disabled={posting}>
      <FormErrors.Provider value={errors}>{children}</FormErrors.Provider>
      <Button type="submit" block>{posting ? 'Saving…' : button}</Button>
    </fieldset>
    {saved && confirmation && <p role="status">{confirmation}</p>}
    {error && <p role="alert">{error}</p>}
  </form>;
}
