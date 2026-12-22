import { notLoaded } from '../../lib/loaded';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { LoadError, ButtonLink, GoalRing, Row, ScreenSkeleton, skyEnd, useThemed } from '../../components/ui';
import { courseProgress, courseSchedule, courseWeek, courseWeekdays, learnWrite, useLearn, type Course } from '../../lib/learn';
import { AddCourseForm, type Save } from './Forms';
import s from './Learn.module.css';

export function LearnView({ courses, base, today, save, preview }: {
  courses: Course[]; base: string; today: string; save?: Save; preview?: boolean;
}) {
  const course = courses.find((item) => courseProgress(item).next);
  const progress = course && courseProgress(course);
  const next = progress?.next;
  const rhythm = course && courseSchedule(course)?.weekdays.map((day) => courseWeekdays[day - 1]).join(', ');
  const themed = useThemed();
  return (
    <div className={s.body}>
      {/* No lesson to continue: the sky is a strip above the list. */}
      {themed && !(course && next) && <div data-sky-end="" ref={skyEnd} />}
      {course && progress && next && (
        <section data-sky-end="" ref={skyEnd} className={s.card} aria-label="Continue learning">
          <p className={s.label}>Continue</p>
          <h2>{course.title}</h2>
          <p>Week {courseWeek(course.starts_on, next.study_on)} · {next.title}</p>
          <div className={s.track} role="progressbar" aria-label="Course progress" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: progress.percent + '%' }} />
          </div>
          <p>{progress.percent}% · Study days {rhythm} · Course study stays separate from your daily score.</p>
          <ButtonLink block to={base + '/' + course.id + '#lesson-' + next.id}>Continue lesson</ButtonLink>
        </section>
      )}
      {courses.length > 0 && (
        <section className={s.lookPanel} aria-label="Your courses">
          {courses.map((item) => {
            const { percent, finished, lessons, next: nextLesson } = courseProgress(item);
            return <Row key={item.id} title={item.title} to={base + '/' + item.id}
              leading={<GoalRing label={item.title + ' progress'} percent={percent} pillar="learning" />}
              subline={nextLesson ? <>{finished} of {lessons.length} lessons · Next up: {nextLesson.title}</> : 'Finished'} />;
          })}
        </section>
      )}
      {courses.length === 0 && <p>Bring a course you’re already taking and make time for it here.</p>}
      {save && <details className={s.detail}><summary>Add a course</summary><AddCourseForm today={today} save={save} /></details>}
      <details className={s.detail}>
        <summary>Scholarships and jobs</summary>
        <p className={s.muted}>{preview ? 'Openings shared by WMT appear here.' : 'No openings listed right now.'}</p>
      </details>
    </div>
  );
}

export function Learn() {
  const learn = useLearn();
  const client = useQueryClient();
  const navigate = useNavigate();
  if (notLoaded(learn)) return <div className={s.body}><LoadError what="your courses" reads={[learn]} /></div>;
  if (!learn.data) return <div className={s.body}><ScreenSkeleton label="Loading your courses" hero={false} rows={4} /></div>;
  if (!learn.data.enabled) return <p className={s.body}>Learn is unavailable in this Space.</p>;
  const save: Save = async (action, args) => {
    const id = await learnWrite(action, { ...args, p_space: learn.space });
    await client.invalidateQueries({ queryKey: learn.queryKey });
    navigate('/grow/learn/' + id);
  };
  return <LearnView courses={learn.data.courses} today={learn.data.today} base="/grow/learn" save={save} />;
}
