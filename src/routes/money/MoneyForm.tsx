import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button, FieldHelp } from '../../components/ui';
import s from './Money.module.css';

export function MoneyField({ label, help, children }: { label: string; help: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className={s.field}>
    <FieldHelp label={<label htmlFor={id}>{label}</label>} help={help} />
    {children(id)}
  </div>;
}

export function MoneyForm({ children, button, onSave, confirmation = 'Saved.', secondary }: {
  children: ReactNode; button: string; secondary?: boolean; confirmation?: string | null; onSave: (data: FormData) => Promise<void> | void;
}) {
  const [posting, setPosting] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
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
  return <form className={s.form} onSubmit={submit}>
    <fieldset disabled={posting}>
      {children}
      <Button type="submit" block variant={secondary ? 'secondary' : 'primary'}>{posting ? 'Saving…' : button}</Button>
    </fieldset>
    {saved && confirmation && <p role="status">{confirmation}</p>}
    {error && <p role="alert">{error}</p>}
  </form>;
}
