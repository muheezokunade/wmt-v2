import { notLoaded } from '../../lib/loaded';
import { useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LoadError, Button, ButtonLink, FieldHelp, Hero, Row, ScreenSkeleton, SubHeader } from '../../components/ui';
import { courseDate, courseLink, courseProgress, courseSchedule, courseWeek, courseWeekdays, learnWrite, readStudyPlan, useLearn, type Course, type Lesson, type StudyDay } from '../../lib/learn';
import { Field, LearnForm, ScheduleFields, type Save } from './Forms';
import { scheduleArgs, value } from './formValues';
import s from './Learn.module.css';

const STATUS = {
  planned: 'Planned', met: 'Met', below_standard: 'Below standard', excused: 'Excused', voluntary: 'Voluntary study',
};

function CoursePlan({ plan, today, course, save }: { plan: StudyDay[]; today: string; course: Course; save?: Save }) {
  const selected = courseSchedule(course);
  const minLogDate = new Date(Date.parse(today) - 7 * 86_400_000).toISOString().slice(0, 10);
  const earliest = course.starts_on > minLogDate ? course.starts_on : minLogDate;
  const [logDate, setLogDate] = useState(today);
  const [breakStarts, setBreakStarts] = useState('');
  return (
    <details className={s.detail}>
      <summary>Study plan</summary>
      <ul className={s.plan}>
        {plan.map((day) => (
          <li key={day.day}><span>{courseDate(day.day)}</span><span>{STATUS[day.status]} · {day.minutes}{day.target_minutes ? ' of ' + day.target_minutes : ''} min</span></li>
        ))}
      </ul>
      {plan.length === 0 && <p className={s.muted}>No study days in this planning window.</p>}
      {save && earliest <= today && (
        <details className={s.detail}><summary>Log study</summary>
          <LearnForm button="Save study" onSave={async (data) => {
            await save('log_learn_study', { p_day: value(data, 'day'), p_minutes: Number(value(data, 'minutes')) });
          }}>
            <Field label="Study date" help="Log today or a date within the last seven days. Study on a day off still counts as voluntary progress.">
              {(id) => <input id={id} name="day" type="date" min={earliest} max={today} value={logDate} onChange={(event) => setLogDate(event.target.value)} required />}
            </Field>
            <Field label="Minutes studied" help="Enter the full amount of time you studied this course on that date. Saving replaces the previous total.">
              {(id) => <input key={logDate + ':' + (plan.find((day) => day.day === logDate)?.minutes ?? 0)} id={id} name="minutes" type="number" min={0} max={1440} defaultValue={plan.find((day) => day.day === logDate)?.minutes ?? 0} required />}
            </Field>
          </LearnForm>
        </details>
      )}
      {save && (
        <details className={s.detail}><summary>Change study days</summary>
          <p>Schedule changes apply from today.</p>
          <LearnForm button="Save schedule" onSave={async (data) => { await save('set_learn_schedule', scheduleArgs(data)); }}>
            <ScheduleFields schedule={selected} />
          </LearnForm>
        </details>
      )}
      {course.learn_breaks.map((item) => <p key={item.starts_on + item.ends_on}>Provider break · {courseDate(item.starts_on)} to {courseDate(item.ends_on)}</p>)}
      {save && (
        <details className={s.detail}><summary>Add a provider break</summary>
          <LearnForm button="Save break" onSave={async (data) => { await save('add_learn_break', { p_starts_on: value(data, 'starts'), p_ends_on: value(data, 'ends') }); }}>
            <Field label="First day off" help="Study commitments during the provider’s break are excused.">
              {(id) => <input id={id} name="starts" type="date" min={today} value={breakStarts} onChange={(event) => setBreakStarts(event.target.value)} required />}
            </Field>
            <Field label="Last day off" help="The last excused date before your course starts back up.">
              {(id) => <input id={id} name="ends" type="date" min={breakStarts || today} required />}
            </Field>
          </LearnForm>
        </details>
      )}
    </details>
  );
}

/** The heading has room for a school's name, not for 2,000 characters. */
const shortProvider = (text: string) => (text.length > 80 ? [...text].slice(0, 79).join('').trimEnd() + '…' : text);

export function CourseView({ course, base, today, plan, save }: {
  course: Course; base: string; today: string; plan: StudyDay[]; save?: Save;
}) {
  const { next, percent, lessons } = courseProgress(course);
  const [changed, setChanged] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const link = courseLink(course.provider);
  const { hash } = useLocation();
  const schedule = courseSchedule(course);
  const last = lessons.reduce((date, lesson) => lesson.study_on > date ? lesson.study_on : date, course.starts_on);
  const weeks = courseWeek(course.starts_on, last);
  const week = Math.min(courseWeek(course.starts_on, today), weeks);
  const thisWeek = lessons.filter((lesson) => courseWeek(course.starts_on, lesson.study_on) === week);
  const behind = lessons.some((lesson) => !lesson.completed_at && lesson.study_on < today);
  const pace = percent === 100 ? 'Course complete' : behind ? 'You have lessons to catch up on' : 'On pace to finish by ' + courseDate(last);
  const rhythm = schedule?.weekdays.map((day) => courseWeekdays[day - 1]).join(', ');
  const lessonId = (lesson: Lesson) => 'lesson-' + lesson.id;
  const bringIntoView = (id: string) => {
    const node = document.getElementById(id);
    node?.scrollIntoView?.({ block: 'nearest' });
    node?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (hash.startsWith('#lesson-')) bringIntoView(hash.slice(1));
  }, [hash]);

  async function toggle(lesson: Lesson, done: boolean) {
    if (!save) return;
    setChanged(lesson.id);
    setError(false);
    try {
      await save('set_learn_lesson', { p_lesson: lesson.id, p_done: done });
    } catch {
      setError(true);
    } finally {
      setChanged(null);
    }
  }
  const lessonItem = (lesson: Lesson) => (
    <div id={lessonId(lesson)} tabIndex={-1} className={s.lesson} key={lesson.id}>
      {save ? (
        <FieldHelp label={<label><input type="checkbox" checked={!!lesson.completed_at} disabled={!!changed} onChange={(event) => { void toggle(lesson, event.target.checked); }} />
          {' '}{lesson.title} · {courseDate(lesson.study_on)}</label>}
          help="Tick this after completing the lesson with your course provider." />
      ) : <span>{lesson.title} · {lesson.completed_at ? 'Done' : lesson.id === next?.id ? 'Next' : courseDate(lesson.study_on)}</span>}
    </div>
  );
  return (
    <>
      <SubHeader title={course.title} subline={[weeks + (weeks === 1 ? ' week' : ' weeks'), link ? link.hostname.replace(/^www\./, '') : shortProvider(course.provider)].filter(Boolean).join(' · ')} backTo={base} />
      <div className={s.body}>
        <div className={s.courseHero}><Hero label={'Week ' + week + ' of ' + weeks} tint="learn" tone="good" value={percent} unit="%" progress={percent}
          progressLabel="Course completion" line={[pace, rhythm && 'Study days ' + rhythm].filter(Boolean).join(' · ')}>
          {next && <Button onClick={() => bringIntoView(lessonId(next))}>Continue: {next.title}</Button>}
          {link && <a className={s.open} href={link.href} target="_blank" rel="noreferrer">Open the course site</a>}
        </Hero></div>
        <div className={s.grid}>
          <section className={s.lookPanel}>
            <h2>Week {week} lessons</h2>
            {error && <p role="alert">Could not save the lesson. Please try again.</p>}
            {thisWeek.length ? thisWeek.map(lessonItem) : <p>No lessons planned for this week.</p>}
            {lessons.some((lesson) => !thisWeek.includes(lesson)) && (
              <section className={s.detail}>
                <h2>Other weeks</h2>
                {lessons.filter((lesson) => !thisWeek.includes(lesson)).map(lessonItem)}
              </section>
            )}
          </section>
          <section className={s.lookPanel}>
            <h2>{percent === 100 ? 'Course finished' : 'When you finish'}</h2>
            <Row title="Certificate and medal" subline={percent === 100 ? 'Course completion medal earned. Certificates will be available once verification launches.' : 'Complete every lesson to earn your course medal.'} />
            <CoursePlan plan={plan} today={today} course={course} save={save} />
            <details className={s.detail}>
              <summary>Milestones</summary>
              {course.learn_milestones.map((item) => <Row key={item.id} title={item.title} subline={courseDate(item.due_on)} />)}
              {save && <LearnForm button="Add milestone" onSave={async (data) => { await save('add_learn_milestone', { p_title: value(data, 'title'), p_due_on: value(data, 'due') }); }}>
                <Field label="Milestone name" help="An exam, an assignment or another course deadline you want to remember.">
                  {(id) => <input id={id} name="title" required maxLength={120} />}
                </Field>
                <Field label="Milestone date" help="WMT will remind you the day before.">
                  {(id) => <input id={id} name="due" type="date" required />}
                </Field>
              </LearnForm>}
            </details>
          </section>
        </div>
      </div>
    </>
  );
}

export function Component() {
  const { course: id } = useParams();
  const learn = useLearn();
  const client = useQueryClient();
  const course = learn.data?.courses.find((item) => item.id === id);
  const queryKey = ['learn-plan', learn.space, id] as const;
  const plan = useQuery({ queryKey, enabled: !!course, queryFn: () => readStudyPlan(id!) });
  const save: Save = async (action, args) => {
    const result = await learnWrite(action, { ...args, p_course: id });
    await Promise.all([client.invalidateQueries({ queryKey: learn.queryKey }), client.invalidateQueries({ queryKey })]);
    return result;
  };
  if (notLoaded(learn) || (course && notLoaded(plan))) return <div className={s.body}><LoadError what="your course" reads={[learn, plan]} /></div>;
  if (learn.isPending || (course && plan.isPending)) return <div className={s.body}><ScreenSkeleton label="Loading your course" hero={false} rows={5} /></div>;
  if (!course || !learn.data) return (
    <><SubHeader title="Course" backTo="/grow/learn" />
      <div className={s.body}><p>We couldn’t find that course.</p><div className={s.actions}><ButtonLink variant="secondary" to="/grow/learn">Back to Learn</ButtonLink></div></div></>
  );
  return <CourseView key={course.id} course={course} today={learn.data.today} plan={plan.data ?? []} base="/grow/learn" save={save} />;
}
