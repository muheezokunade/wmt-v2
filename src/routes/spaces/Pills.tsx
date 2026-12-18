import { useId } from 'react';
import s from './Pills.module.css';

/** One choice out of a few, as a row of pills (MT-01, MT-02). A radio group underneath. */
export function Pills<T extends string | number | boolean>({ label, value, options, onPick }: { label: string; value: T; options: ReadonlyArray<readonly [T, string]>; onPick: (value: T) => void }) {
  const name = useId();
  return (
    <fieldset className={s.pills}>
      <legend>{label}</legend>
      {options.map(([v, words]) => (
        <label key={String(v)} className={v === value ? s.on : undefined}>
          <input type="radio" name={name} checked={v === value} onChange={() => onPick(v)} />{words}
        </label>
      ))}
    </fieldset>
  );
}
