import type { ReactNode } from 'react';
import type { ReaderSettings as Preferences } from '../../lib/quranReader';
import { Field } from './QuranForms';
import s from './Reader.module.css';

export function ReaderSettings({ value, disabled, onChange, children }: {
  value: Preferences;
  disabled: boolean;
  onChange: (patch: Partial<Preferences>) => void;
  /** More settings with their own saving (the daily action), after the reading ones. */
  children?: ReactNode;
}) {
  // UI audit finding 10: the reading settings live in one sheet (opened from the header), not a
  // disclosure under the page.
  return <div className={s.settings}>
    <fieldset disabled={disabled}>
      <Field label="Arabic script" help="The QPC font follows the printed Mushaf layout. In verse mode it uses Uthmani Hafs.">
        {(id) => <select id={id} value={value.script} onChange={(event) =>
          onChange({ script: event.target.value as Preferences['script'] })}>
          <option value="qpc">QPC page font</option>
          <option value="uthmani">Uthmani Hafs</option>
          <option value="indopak">IndoPak</option>
        </select>}
      </Field>
      <Field label="Arabic text size" help="Larger text wraps to fit your screen.">
        {(id) => <select id={id} value={value.arabic_size}
          onChange={(event) => onChange({ arabic_size: Number(event.target.value) })}>
          {[1, 2, 3, 4, 5].map((size) => <option key={size} value={size}>{size} of 5</option>)}
        </select>}
      </Field>
      <Field label="Show translation" help="Show the translation under each ayah in verse mode, in your translation language.">
        {(id) => <input id={id} type="checkbox" checked={value.show_translation}
          onChange={(event) => onChange({ show_translation: event.target.checked })} />}
      </Field>
      <Field label="Translation text size" help="Choose how large the translation appears under each ayah.">
        {(id) => <select id={id} value={value.translation_size}
          onChange={(event) => onChange({ translation_size: Number(event.target.value) })}>
          {[1, 2, 3, 4, 5].map((size) => <option key={size} value={size}>{size} of 5</option>)}
        </select>}
      </Field>
    </fieldset>
    {children}
  </div>;
}
