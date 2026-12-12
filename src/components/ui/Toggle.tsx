import { useId, type ReactNode } from 'react';
import { HelpButton } from './HelpButton';
import s from './Controls.module.css';

type ToggleProps = { title: string; subline?: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean; help?: ReactNode };

/** 44 x 26 switch, teal when on, always in a row that says what it does (07 A3). */
export function Toggle({ title, subline, checked, onChange, disabled, help }: ToggleProps) {
  const id = useId();
  const subId = useId();
  const row = (
    <div className={s.toggleRow}>
      <span className={s.toggleText}>
        <span style={{ display: 'block' }}>
          <span id={id} className={s.toggleTitle}>{title}</span>
          {subline && <span id={subId} className={s.toggleSub}>{subline}</span>}
        </span>
        {help && <HelpButton about={title}>{help}</HelpButton>}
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
  return row;
}
