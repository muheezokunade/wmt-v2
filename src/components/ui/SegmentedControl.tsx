import { useRef } from 'react';
import s from './Controls.module.css';

/**
 * UI audit 6 Dec, finding 23: one look for a choice between a few options (a chip-coloured track,
 * 44px tall, the chosen one ink with white 14 / 600 text). A radio group: arrow keys move the choice.
 */
export function SegmentedControl<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: ReadonlyArray<{ id: T; name: string }>;
  value: T;
  onChange: (id: T) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  function onKeyDown(e: React.KeyboardEvent) {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = options.findIndex((o) => o.id === value);
    const next = options[(i + step + options.length) % options.length];
    if (!next) return;
    onChange(next.id);
    ref.current?.querySelector<HTMLButtonElement>(`[data-id="${next.id}"]`)?.focus();
  }
  return (
    <div ref={ref} role="radiogroup" aria-label={label} className={s.segments} onKeyDown={onKeyDown}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" data-id={o.id} aria-checked={o.id === value}
          tabIndex={o.id === value ? 0 : -1} className={s.segment} onClick={() => onChange(o.id)}>
          {o.name}
        </button>
      ))}
    </div>
  );
}
