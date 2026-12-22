import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button, Chip, FieldHelp } from '../../components/ui';
import { courseWeekdays, type Schedule } from '../../lib/learn';
import { saveProblem } from './formValues';
import s from './Learn.module.css';

export type Save = (action: string, args: Record<string, unknown>) => Promise<unknown>;

export function Field({ label, help, children }: {
  label: string; help: string; children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className={s.field}>
      <FieldHelp label={<label htmlFor={id}>{label}</label>} help={help} />
      {children(id)}
    </div>
  );
}

export function LearnForm({ children, button, onSave }: {
  children: ReactNode; button: string; onSave: (data: FormData) => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setStatus('');
    setError(false);
    try {
      await onSave(data);
      setStatus('Saved.');
    } catch (e) {
      setError(true);
      setStatus(saveProblem(e));
    } finally {
      setPending(false);
    }
  }
  return (
    <form className={s.form} onSubmit={submit}>
      <fieldset disabled={pending} className={s.form}>
        {children}
        <div className={s.actions}><Button type="submit">{pending ? 'Saving…' : button}</Button></div>
      </fieldset>
      {status && <div role={error ? 'alert' : 'status'}>{status}</div>}
    </form>
  );
}

/** The days of the week as chips. How many a week is worked out from them. */
export function DayPicker({ value, onChange, invalid }: { value: number[]; onChange: (days: number[]) => void; invalid?: boolean }) {
  return (
    <div className={s.days}>
      {courseWeekdays.map((name, index) => {
        const day = index + 1;
        const on = value.includes(day);
        return <Chip key={day} selected={on} data-invalid={invalid && index === 0 ? '' : undefined}
          onClick={() => onChange(on ? value.filter((item) => item !== day) : [...value, day].sort((a, b) => a - b))}>{name}</Chip>;
      })}
    </div>
  );
}

export function ScheduleFields({ schedule }: { schedule?: Schedule }) {
  const [days, setDays] = useState(schedule?.weekdays ?? []);
  return (
    <>
      <div className={s.field} role="group" aria-label="Study days">
        <FieldHelp label={<span>Study days</span>} help="Tap the days you’ll study." />
        <DayPicker value={days} onChange={setDays} />
        {days.map((day) => <input key={day} type="hidden" name="weekday" value={day} />)}
      </div>
      <Field label="Minutes per study day" help="This is your daily course target. You meet your commitment when you log at least 80% of these minutes.">
        {(id) => <input id={id} name="target" type="number" required min={1} max={1440} defaultValue={schedule?.target_minutes ?? 30} />}
      </Field>
      <Field label="Study deadline" help="The time on your own clock when WMT checks whether you met the course commitment.">
        {(id) => <input id={id} name="due" type="time" required defaultValue={schedule?.due_time.slice(0, 5) ?? '21:00'} />}
      </Field>
    </>
  );
}
