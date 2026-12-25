import { useId, useState, type ReactNode } from 'react';
import { useMotion } from '../../lib/motion';
import { HelpButton } from './HelpButton';
import s from './Controls.module.css';

type ToggleProps = { title: string; subline?: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean; help?: ReactNode;
  /** Only the switch, for a row that already says what it's about. The title is its name. */
  compact?: boolean;
  /** GOAL-TIME (Reviewer, 25 Dec): the (i) beside the title, not alone on a line under the words. */
  helpBeside?: boolean };

/** 44 x 26 switch, teal when on, always in a row that says what it does (07 A3). */
export function Toggle({ title, subline, checked, onChange, disabled, help, compact, helpBeside = false }: ToggleProps) {
  const id = useId();
  const subId = useId();
  // UI-MOTION: the knob squashes as it moves (200 ms), only after she has flipped it, not on load.
  const motion = useMotion();
  const [moved, setMoved] = useState(false);
  const control = (
    <button
      type="button"
      role="switch"
      className={s.toggle}
      aria-checked={checked}
      aria-label={compact ? title : undefined}
      aria-labelledby={compact ? undefined : id}
      aria-describedby={subline && !compact ? subId : undefined}
      disabled={disabled}
      data-moved={(motion && moved) || undefined}
      onClick={() => {
        setMoved(true);
        onChange(!checked);
      }}
    />
  );
  if (compact) return control;
  return (
    <div className={s.toggleRow}>
      <span className={s.toggleText}>
        <span style={{ display: 'block' }}>
          {helpBeside && help ? (
            <span className={s.toggleTitleLine}>
              <span id={id} className={s.toggleTitle}>{title}</span>
              <HelpButton about={title}>{help}</HelpButton>
            </span>
          ) : <span id={id} className={s.toggleTitle}>{title}</span>}
          {subline && <span id={subId} className={s.toggleSub}>{subline}</span>}
        </span>
        {help && !helpBeside && <HelpButton about={title}>{help}</HelpButton>}
      </span>
      {control}
    </div>
  );
}
