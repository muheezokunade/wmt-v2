import { useState, type ReactNode } from 'react';
import { FieldHelp } from '../../components/ui/WhatsThis';
import s from './Goals.module.css';

/** GOAL-SIM 2: a number they can clear and type again. Empty is null, never a nought put back under their thumb. */
export function NumberField({ id, label, help, value, onChange, step = 1, max = 100_000_000, children }: {
  id: string; label: string; help: ReactNode; value: number | null; onChange: (n: number | null) => void; step?: number; max?: number; children?: ReactNode;
}) {
  const [text, setText] = useState<string | null>(null);
  const said = text !== null && (text === '' ? null : Number(text)) === value ? text : value === null ? '' : String(value);
  const input = (
    <input id={id} className={s.input} type="number" inputMode="decimal" min={0} max={max} step={step} value={said}
      onChange={(e) => {
        const n = e.target.value === '' ? null : Math.min(max, Math.max(0, Number(e.target.value)));
        setText(n !== null && n !== Number(e.target.value) ? null : e.target.value);
        onChange(n);
      }} />
  );
  return (
    <>
      <FieldHelp label={<label className={s.label} htmlFor={id}>{label}</label>} help={help} about={label.toLowerCase()} />
      {children ? <div className={s.target}>{input}{children}</div> : input}
    </>
  );
}
