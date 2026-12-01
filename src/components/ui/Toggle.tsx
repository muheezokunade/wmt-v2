import { useId } from 'react';
import s from './Controls.module.css';

type ToggleProps = { title: string; subline?: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean };

/** 44 x 26 switch, teal when on, always in a row that says what it does (07 A3). */
export function Toggle({ title, subline, checked, onChange, disabled }: ToggleProps) {
  const id = useId();
  return (
    <div className={s.toggleRow}>
      <span className={s.toggleText} id={id}>
        <span className={s.toggleTitle}>{title}</span>
        {subline && <span className={s.toggleSub}>{subline}</span>}
      </span>
      <button
        type="button"
        role="switch"
        className={s.toggle}
        aria-checked={checked}
        aria-labelledby={id}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      />
    </div>
  );
}
