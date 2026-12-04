import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button, FieldHelp } from '../../components/ui';
import { courseWeekdays, type Schedule } from '../../lib/learn';
import { scheduleArgs, value } from './formValues';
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
      const message = (e as { message?: string })?.message;
      setStatus(message === 'choose_matching_study_days' ? 'Choose exactly as many study days as your weekly frequency.'
        : message === 'invalid_course_lessons' ? 'Use lesson dates on or after the course start.'
          : 'Could not save. Check your entries and try again.');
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

export function ScheduleFields({ schedule }: { schedule?: Schedule }) {
  return (
    <>
      <Field label="Study days per week" help="Choose how many days you plan to study each week, from one to seven.">
        {(id) => <input id={id} name="frequency" type="number" required min={1} max={7} defaultValue={schedule?.frequency ?? 2} />}
      </Field>
      <fieldset>
        <legend>Study days</legend>
        <FieldHelp label="Weekdays" help="Pick the same number of weekdays as your weekly plan." />
        <div className={s.actions}>
          {courseWeekdays.map((day, index) => (
            <label key={day}><input name="weekday" type="checkbox" value={index + 1} defaultChecked={schedule?.weekdays.includes(index + 1)} /> {day}</label>
          ))}
        </div>
      </fieldset>
      <Field label="Minutes per study day" help="This is your daily course target. You meet your commitment when you log at least 80% of these minutes.">
        {(id) => <input id={id} name="target" type="number" required min={1} max={1440} defaultValue={schedule?.target_minutes ?? 30} />}
      </Field>
      <Field label="Study deadline" help="The time on your own clock when WMT checks whether you met the course commitment.">
        {(id) => <input id={id} name="due" type="time" required defaultValue={schedule?.due_time.slice(0, 5) ?? '21:00'} />}
      </Field>
    </>
  );
}

export function AddCourseForm({ today, save }: { today: string; save: Save }) {
  const [lessonCount, setLessonCount] = useState(1);
  return (
    <LearnForm button="Save course" onSave={async (data) => {
      await save('create_learn_course', {
        p_title: value(data, 'title'), p_provider: value(data, 'provider'), p_starts_on: value(data, 'starts'),
        p_lessons: Array.from({ length: lessonCount }, (_, i) => ({
          title: value(data, 'lesson' + i), study_on: value(data, 'date' + i),
        })),
        ...scheduleArgs(data),
      });
    }}>
      <Field label="Course name" help="Use the name of a course you are already taking.">
        {(id) => <input id={id} name="title" maxLength={120} required />}
      </Field>
      <Field label="Provider (optional)" help="The school, platform or teacher offering the course.">
        {(id) => <input id={id} name="provider" maxLength={120} />}
      </Field>
      <Field label="Course start" help="The first date of your study plan or semester.">
        {(id) => <input id={id} name="starts" type="date" defaultValue={today} required />}
      </Field>
      <ScheduleFields />
      {Array.from({ length: lessonCount }, (_, i) => (
        <fieldset className={s.form} key={i}>
          <legend>Lesson {i + 1}</legend>
          <Field label="Lesson name" help="Use the lesson name from your course outline. List the lessons in the order you will take them.">
            {(id) => <input id={id} name={'lesson' + i} required maxLength={120} />}
          </Field>
          <Field label="Planned lesson date" help="This puts the lesson in the right week of your study plan.">
            {(id) => <input id={id} name={'date' + i} type="date" defaultValue={today} required />}
          </Field>
        </fieldset>
      ))}
      <div className={s.actions}>
        <Button variant="secondary" disabled={lessonCount >= 200} onClick={() => setLessonCount(lessonCount + 1)}>Add a lesson</Button>
        {lessonCount > 1 && <Button variant="secondary" onClick={() => setLessonCount(lessonCount - 1)}>Remove last lesson</Button>}
      </div>
    </LearnForm>
  );
}
