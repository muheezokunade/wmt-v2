import { useId, useState, type ReactNode } from 'react';
import s from './Controls.module.css';

/**
 * A field's label with a small "What's this?" that opens a plain-words explanation under it
 * (Dec-35). The explanation stays open until tapped again.
 */
export function FieldHelp({ label, help }: { label: ReactNode; help: ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className={s.help}>
      {label}
      <button type="button" className={s.helpButton} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        What&apos;s this?
      </button>
      <p id={id} className={s.helpText} hidden={!open}>
        {help}
      </p>
    </div>
  );
}
