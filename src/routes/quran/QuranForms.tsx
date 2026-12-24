import { cloneElement, isValidElement, useId, useState, type FormEvent, type ReactElement, type ReactNode } from 'react';
import { Button, FieldHelp } from '../../components/ui';
import s from './Quran.module.css';

/** N-07: `help` is for a word a member may not know; `hint` is short and always shown; most fields need neither. */
export function Field({ label, help, hint, children }: { label: string; help?: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  const field = children(id);
  return <div className={s.field}>
    {help ? <FieldHelp label={<label htmlFor={id}>{label}</label>} help={help} /> : <label htmlFor={id}>{label}</label>}
    {hint && <small id={id + 'h'} className={s.hint}>{hint}</small>}
    {hint && isValidElement(field) ? cloneElement(field as ReactElement<{ 'aria-describedby'?: string }>, { 'aria-describedby': id + 'h' }) : field}
  </div>;
}

export function QuranForm({ children, button, save }: {
  children?: ReactNode; button: string; save: (data: FormData) => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'success' | 'error' | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setResult(null);
    try {
      await save(data);
      setResult('success');
    } catch {
      setResult('error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className={s.form}>
      <fieldset disabled={busy} className={s.form}>
        {children}
        <div><Button type="submit" variant="secondary">{busy ? 'Saving…' : button}</Button></div>
      </fieldset>
      {result === 'success' && <small role="status">Saved.</small>}
      {result === 'error' && <small role="alert">Could not save. Check your entries and try again.</small>}
    </form>
  );
}

export function Rating({ label = 'How firm does it feel?' }: { label?: string }) {
  return (
    <Field label={label}>
      {(id) => <select id={id} name="rating" defaultValue="3">
        <option value="1">1 · Needs practice</option><option value="2">2 · Still learning</option>
        <option value="3">3 · Getting firmer</option><option value="4">4 · Firm</option><option value="5">5 · Very firm</option>
      </select>}
    </Field>
  );
}
