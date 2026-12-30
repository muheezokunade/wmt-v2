import { Chip, ChipGroup } from '../../components/ui';
import { WEEKDAYS } from '../../lib/goals';
import type { SimSchedule } from '../../lib/simulator/core';
import s from './Goals.module.css';

const KINDS = [['daily', 'Daily'], ['weekdays', 'Weekdays'], ['days', 'Choose days'], ['perWeek', 'Times a week']] as const;

/** GOAL-SIM 2: when an action falls due, as the simulator's own page asks it. */
export function HowOften({ value, onChange }: { value: SimSchedule; onChange: (s: SimSchedule) => void }) {
  return (
    <>
      <span className={s.label}>How often</span>
      <ChipGroup label="How often" single>
        {KINDS.map(([kind, name]) => (
          <Chip key={kind} mode="radio" selected={value.kind === kind}
            onClick={() => onChange(kind === 'days' ? { kind, days: value.kind === 'days' ? value.days : [1, 3, 5] } : kind === 'perWeek' ? { kind, times: 3 } : { kind })}>{name}</Chip>
        ))}
      </ChipGroup>
      {value.kind === 'days' && (
        <div className={s.days} role="group" aria-label="Days">
          {WEEKDAYS.map((d, i) => (
            <Chip key={d} selected={value.days.includes(i)}
              onClick={() => onChange({ kind: 'days', days: value.days.includes(i) ? value.days.filter((x) => x !== i) : [...value.days, i].sort() })}>{d}</Chip>
          ))}
        </div>
      )}
      {value.kind === 'perWeek' && (
        <input aria-label="Times a week" className={s.input} type="number" inputMode="numeric" min={1} max={7} value={value.times}
          onChange={(e) => onChange({ kind: 'perWeek', times: Math.min(7, Math.max(1, Math.round(Number(e.target.value)) || 1)) })} />
      )}
    </>
  );
}
