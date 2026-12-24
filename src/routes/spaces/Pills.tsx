import { useId, type ReactNode } from 'react';
import { HelpButton } from '../../components/ui/HelpButton';
import s from './Pills.module.css';

/** One choice out of a few, as a row of pills (MT-01, MT-02). A radio group underneath. */
export function Pills<T extends string | number | boolean>({ label, value, options, onPick, help }: { label: string; value: T; options: ReadonlyArray<readonly [T, string]>; onPick: (value: T) => void; help?: ReactNode }) {
  const name = useId();
  return (
    // With a "What's this?", the group is named by its words alone, not the button's too.
    <fieldset className={s.pills} aria-labelledby={help ? `${name}-label` : undefined}>
      <legend className={help ? s.withHelp : undefined}>
        {help ? <span id={`${name}-label`}>{label}</span> : label}
        {help && <HelpButton about={label}>{help}</HelpButton>}
      </legend>
      {options.map(([v, words]) => (
        <label key={String(v)} className={v === value ? s.on : undefined}>
          <input type="radio" name={name} checked={v === value} onChange={() => onPick(v)} />{words}
        </label>
      ))}
    </fieldset>
  );
}
