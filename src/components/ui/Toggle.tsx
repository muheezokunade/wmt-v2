import { useId, useState, type ReactNode } from 'react';
import s from './Controls.module.css';

type ToggleProps = { title: string; subline?: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean; help?: ReactNode };

/** 44 x 26 switch, teal when on, always in a row that says what it does (07 A3). */
export function Toggle({ title, subline, checked, onChange, disabled, help }: ToggleProps) {
  const id = useId();
  const subId = useId();
  const helpId = useId();
  const [open, setOpen] = useState(false);
  const row = (
    <div className={s.toggleRow}>
      <span className={s.toggleText}>
        <span style={{ display: 'block' }}>
          <span id={id} className={s.toggleTitle}>{title}</span>
          {subline && <span id={subId} className={s.toggleSub}>{subline}</span>}
        </span>
        {help && (
          <button type="button" className={s.helpButton} aria-expanded={open} aria-controls={helpId} onClick={() => setOpen((o) => !o)}>
            What&apos;s this?
          </button>
        )}
      </span>
      <button
        type="button"
        role="switch"
        className={s.toggle}
        aria-checked={checked}
        aria-labelledby={id}
        aria-describedby={subline ? subId : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      />
    </div>
  );
  if (!help) return row;
  return (
    <div>
      {row}
      <p id={helpId} className={s.helpText} hidden={!open}>
        {help}
      </p>
    </div>
  );
}
