import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, FieldError, HelpButton, LoadError, ScreenSkeleton, SubHeader } from '../../components/ui';
import { learnWrite, lessonDates, useLearn } from '../../lib/learn';
import { notLoaded } from '../../lib/loaded';
import { DayPicker, type Save } from './Forms';
import { saveProblem } from './formValues';
import s from './Learn.module.css';

type Lesson = { title: string; date: string | null };
type Problems = Partial<Record<string, string>>;

const STEPS = ['What are you taking?', 'When will you study?', 'What’s first?'];
/** The database's limit. A longer link is said, not cut short, or it would open the wrong page. */
const PROVIDER_MAX = 120;
const HELP = 'Learn keeps time for a course you’re already taking somewhere else. A study day counts when you log at least 80% of its minutes, and you can log up to 7 days back. It doesn’t change your daily score.';

/** M-17: three short steps, in place of one form of more than twelve fields. */
export function AddCourse({ today, back, save }: { today: string; back: string; save: Save }) {
  // The step is in the history, so the phone's own Back goes to the step before, with everything still typed.
  const navigate = useNavigate();
  const asked = (useLocation().state as { step?: number } | null)?.step ?? 0;
  const [reached, setReached] = useState(0);
  const step = Math.min(asked, reached);
  // A step from before a reload, or after the course was saved: nothing is typed any more.
  const stale = asked > 0 && reached === 0;
  useEffect(() => { if (stale) void navigate('.', { replace: true, state: null }); }, [stale, navigate]);
  const [title, setTitle] = useState('');
  const [provider, setProvider] = useState('');
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [starts, setStarts] = useState(today);
  const [minutes, setMinutes] = useState('30');
  const [due, setDue] = useState('21:00');
  // A lesson's date follows the study days until the member picks one.
  const [lessons, setLessons] = useState<Lesson[]>([{ title: '', date: null }]);
  const [problems, setProblems] = useState<Problems>({});
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState('');
  const form = useRef<HTMLFormElement>(null);
  // Next was tapped and something was missing: go to it once, not each time a message clears.
  const checked = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const suggested = lessonDates(starts, weekdays, lessons.length);
  const dateOf = (index: number) => lessons[index]!.date ?? suggested[index] ?? starts;

  // A new step starts at its heading; the first one leaves focus where the screen put it.
  const shown = useRef(0);
  useEffect(() => {
    if (shown.current !== step) heading.current?.focus();
    shown.current = step;
  }, [step]);
  useEffect(() => {
    if (checked.current) form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid]')?.focus();
    checked.current = false;
  }, [problems]);

  function check(): Problems {
    const found: Problems = {};
    if (step === 0 && !title.trim()) found.title = 'Give the course a name.';
    if (step === 0 && provider.trim().length > PROVIDER_MAX) found.provider = `Use ${PROVIDER_MAX} characters or fewer. A shorter link to the course works too.`;
    if (step === 1) {
      if (!weekdays.length) found.days = 'Choose at least one day.';
      if (!starts) found.starts = 'Choose the day it starts.';
      if (!/^\d+$/.test(minutes) || Number(minutes) < 1 || Number(minutes) > 1440) found.minutes = 'Enter minutes from 1 to 1,440.';
      if (!due) found.due = 'Choose a time.';
    }
    if (step === 2) lessons.forEach((lesson, i) => {
      if (!lesson.title.trim()) found['lesson' + i] = 'Give the lesson a name.';
      if (!dateOf(i)) found['date' + i] = 'Choose a date.';
      else if (dateOf(i) < starts) found['date' + i] = 'Choose a date on or after the course starts.';
    });
    return found;
  }

  async function next(event: FormEvent) {
    event.preventDefault();
    const found = check();
    checked.current = Object.keys(found).length > 0;
    setProblems(found);
    setFailed('');
    if (Object.keys(found).length) return;
    if (step < 2) {
      setReached(Math.max(reached, step + 1));
      void navigate('.', { state: { step: step + 1 } });
      return;
    }
    setSaving(true);
    try {
      await save('create_learn_course', {
        p_title: title.trim(), p_provider: provider.trim(), p_starts_on: starts,
        p_frequency: weekdays.length, p_weekdays: weekdays, p_target_minutes: Number(minutes), p_due_time: due,
        p_lessons: lessons.map((lesson, i) => ({ title: lesson.title.trim(), study_on: dateOf(i) })),
      });
    } catch (error) {
      setFailed(saveProblem(error));
      setSaving(false);
    }
  }
  const field = (name: string) => ({ id: 'course-' + name, 'aria-invalid': problems[name] ? true : undefined, 'aria-describedby': problems[name] ? 'course-' + name + '-error' : undefined });
  const problem = (name: string) => <FieldError id={'course-' + name + '-error'}>{problems[name] ?? null}</FieldError>;
  const change = (index: number, patch: Partial<Lesson>) => setLessons(lessons.map((lesson, i) => (i === index ? { ...lesson, ...patch } : lesson)));

  return <>
    <SubHeader title="Add a course" subline={`Step ${step + 1} of 3`} {...(step ? { onBack: () => { setProblems({}); void navigate(-1); } } : { backTo: back })} />
    <form ref={form} className={`${s.body} ${s.steps}`} noValidate onSubmit={(event) => { void next(event); }}>
      <div className={s.stepHead}>
        <h2 ref={heading} tabIndex={-1}>{STEPS[step]}</h2>
        <HelpButton about="How Learn works">{HELP}</HelpButton>
      </div>

      {step === 0 && <>
        <div className={s.field}>
          <label htmlFor="course-title">Course name</label>
          <input {...field('title')} maxLength={120} value={title} placeholder="e.g. Python for data analysis" onChange={(e) => setTitle(e.target.value)} />
          {problem('title')}
        </div>
        <div className={s.field}>
          <label htmlFor="course-provider">School, app or link <span className={s.optional}>(optional)</span></label>
          <input {...field('provider')} value={provider} onChange={(e) => setProvider(e.target.value)} />
          {problem('provider')}
        </div>
      </>}

      {step === 1 && <>
        <div className={s.field} role="group" aria-labelledby="course-days-label" aria-describedby={problems.days ? 'course-days-error' : undefined}>
          <span id="course-days-label">Study days{weekdays.length ? ` · ${weekdays.length} a week` : ''}</span>
          <DayPicker value={weekdays} onChange={(days) => { setWeekdays(days); if (problems.days && days.length) setProblems({ ...problems, days: undefined }); }} invalid={!!problems.days} />
          {problem('days')}
        </div>
        <div className={s.pair}>
          <div className={s.field}>
            <label htmlFor="course-minutes">Minutes each day</label>
            <input {...field('minutes')} inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value.trim())} />
            {problem('minutes')}
          </div>
          <div className={s.field}>
            <label htmlFor="course-due">Done by</label>
            <input {...field('due')} type="time" value={due} onChange={(e) => setDue(e.target.value)} />
            {problem('due')}
          </div>
        </div>
        <div className={s.field}>
          <label htmlFor="course-starts">Starts on</label>
          <input {...field('starts')} type="date" value={starts} onChange={(e) => setStarts(e.target.value)} />
          {problem('starts')}
        </div>
      </>}

      {step === 2 && <>
        <p className={s.muted}>Add the first lesson from your course outline, and more if you know them.</p>
        {lessons.map((lesson, i) => <div className={s.lessonRow} key={i}>
          <div className={s.field}>
            <label htmlFor={'course-lesson' + i}>{i ? `Lesson ${i + 1}` : 'First lesson'}</label>
            <input {...field('lesson' + i)} maxLength={120} value={lesson.title} onChange={(e) => change(i, { title: e.target.value })} />
            {problem('lesson' + i)}
          </div>
          <div className={s.field}>
            <label htmlFor={'course-date' + i}>{i ? `Lesson ${i + 1} date` : 'First lesson date'}</label>
            <input {...field('date' + i)} type="date" min={starts} value={dateOf(i)} onChange={(e) => change(i, { date: e.target.value })} />
            {problem('date' + i)}
          </div>
        </div>)}
        <div className={s.actions}>
          <Button variant="secondary" disabled={lessons.length >= 200} onClick={() => setLessons([...lessons, { title: '', date: null }])}>Add another lesson</Button>
          {lessons.length > 1 && <Button variant="secondary" onClick={() => { setProblems({}); setLessons(lessons.slice(0, -1)); }}>Remove the last one</Button>}
        </div>
      </>}

      {failed && <p role="alert">{failed}</p>}
      <Button block type="submit" disabled={saving}>{step < 2 ? 'Next' : saving ? 'Saving…' : 'Save course'}</Button>
    </form>
  </>;
}

export function Component() {
  const learn = useLearn();
  const client = useQueryClient();
  const navigate = useNavigate();
  const back = '/grow/learn';
  if (notLoaded(learn)) return <><SubHeader title="Add a course" backTo={back} /><div className={s.body}><LoadError what="your courses" reads={[learn]} /></div></>;
  if (!learn.data) return <><SubHeader title="Add a course" backTo={back} /><div className={s.body}><ScreenSkeleton label="Loading" hero={false} rows={3} /></div></>;
  if (!learn.data.enabled) return <><SubHeader title="Add a course" backTo={back} /><p className={s.body}>Learn isn’t open yet.</p></>;
  return <AddCourse today={learn.data.today} back={back} save={async (action, args) => {
    const id = await learnWrite(action, { ...args, p_space: learn.space });
    await client.invalidateQueries({ queryKey: learn.queryKey });
    navigate(back + '/' + id, { replace: true });
  }} />;
}
