import { notLoaded } from '../../lib/loaded';
import { LoadError, ButtonLink, GoalRing, Row, ScreenSkeleton, skyEnd } from '../../components/ui';
import { courseProgress, courseWeek, courseWeekdays, nextStudyDay, useLearn, type Course } from '../../lib/learn';
import s from './Learn.module.css';

export function LearnView({ courses, base, today, preview }: {
  courses: Course[]; base: string; today: string; preview?: boolean;
}) {
  const course = courses.find((item) => courseProgress(item).next);
  const progress = course && courseProgress(course);
  const next = progress?.next;
  const studyDay = course && nextStudyDay(course, today);
  // The course in the hero isn't said twice.
  const others = courses.filter((item) => item !== course);
  return (
    <div className={s.body}>
      {!(course && next) && (
        <section data-sky-end="" ref={skyEnd} className={`${s.card} ${s.invite}`} aria-label="Add a course">
          <h2>{courses.length ? 'You’ve finished every course here' : 'Bring a course you’re already taking'}</h2>
          <p>{courses.length ? 'Add the next one when you’re ready.' : 'Pick your study days and we’ll keep time for it.'}</p>
          <ButtonLink block to={base + '/add'}>Add a course</ButtonLink>
        </section>
      )}
      {course && progress && next && (
        <section data-sky-end="" ref={skyEnd} className={s.card} aria-label="Continue learning">
          <p className={s.label}>Continue</p>
          <h2>{course.title}</h2>
          <p>Week {courseWeek(course.starts_on, next.study_on)} · {next.title}</p>
          <div className={s.track} role="progressbar" aria-label="Course progress" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: progress.percent + '%' }} />
          </div>
          <p>{progress.percent}% done{studyDay && (studyDay === today ? ' · study day today' : ' · next study day ' + courseWeekdays[(new Date(studyDay).getUTCDay() + 6) % 7])}</p>
          <ButtonLink block to={base + '/' + course.id + '#lesson-' + next.id}>Continue lesson</ButtonLink>
        </section>
      )}
      {others.length > 0 && (
        <section className={s.lookPanel}>
          <h2>{course ? 'Your other courses' : 'Your courses'}</h2>
          {others.map((item) => {
            const { percent, finished, lessons, next: nextLesson } = courseProgress(item);
            return <Row key={item.id} title={item.title} to={base + '/' + item.id}
              leading={<GoalRing label={item.title + ' progress'} percent={percent} pillar="learning" />}
              subline={nextLesson ? <>{finished} of {lessons.length} {lessons.length === 1 ? 'lesson' : 'lessons'} · Next up: {nextLesson.title}</> : 'Finished'} />;
          })}
        </section>
      )}
      {course && <div className={s.lookPanel}><Row title="Add a course" to={base + '/add'} /></div>}
      <details className={s.detail}>
        <summary>Scholarships and jobs</summary>
        <p className={s.muted}>{preview ? 'Openings shared by WMT appear here.' : 'No openings listed right now.'}</p>
      </details>
      {courses.length > 0 && <p className={s.muted}>Course study stays separate from your daily score.</p>}
    </div>
  );
}

export function Learn() {
  const learn = useLearn();
  if (notLoaded(learn)) return <div className={s.body}><LoadError what="your courses" reads={[learn]} /></div>;
  if (!learn.data) return <div className={s.body}><ScreenSkeleton label="Loading your courses" hero={false} rows={4} /></div>;
  if (!learn.data.enabled) return <p className={s.body}>Learn isn’t open yet.</p>;
  return <LearnView courses={learn.data.courses} today={learn.data.today} base="/grow/learn" />;
}
