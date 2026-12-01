import type { ButtonHTMLAttributes, ReactNode } from 'react';
import s from './Controls.module.css';

export type Pillar = 'faith' | 'health' | 'learning' | 'work';

type ChipProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'role'> & {
  selected: boolean;
  /** 'toggle' for several at once (aria-pressed), 'radio' for one of a set (aria-checked). */
  mode?: 'toggle' | 'radio';
  pillar?: Pillar;
  children: ReactNode;
};

/** Pill button for filters and single choices: black when selected (07 A3). */
export function Chip({ selected, mode = 'toggle', pillar, children, className, ...rest }: ChipProps) {
  const state = mode === 'radio' ? { role: 'radio' as const, 'aria-checked': selected } : { 'aria-pressed': selected };
  return (
    <button type="button" className={[s.chip, className].filter(Boolean).join(' ')} {...state} {...rest}>
      {pillar && <span className={`${s.dot} ${s[pillar]}`} aria-hidden="true" />}
      {children}
    </button>
  );
}

/** Wraps chips; use role "radiogroup" for single choice. */
export function ChipGroup({ label, single, children }: { label: string; single?: boolean; children: ReactNode }) {
  return (
    <div className={s.chips} role={single ? 'radiogroup' : 'group'} aria-label={label}>
      {children}
    </div>
  );
}
