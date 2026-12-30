import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BottomNav, TabHeader, Tabs } from '../../components/ui';
import { AddCourse } from '../learn/AddCourse';
import { CourseView } from '../learn/Course';
import { LearnView } from '../learn/Learn';
import type { Course } from '../../lib/learn';

const base = '/dev/learn';
const today = '2026-11-30';
const python: Course = {
  id: 'python', title: 'Python for data analysis', provider: 'DataCamp track', starts_on: '2026-11-09',
  learn_schedules: [{ frequency: 2, weekdays: [2, 6], target_minutes: 30, due_time: '21:00:00', effective_on: '2026-11-09' }],
  learn_breaks: [], learn_milestones: [{ id: 'project', title: 'Clean a sales file', due_on: '2026-12-05' }],
  learn_lessons: [
    { id: 'intro', title: 'Open a notebook', study_on: '2026-11-09', position: 1, completed_at: '2026-11-09' },
    { id: 'lists', title: 'Work with lists', study_on: '2026-11-16', position: 2, completed_at: '2026-11-16' },
    { id: 'reading', title: 'Read files', study_on: '2026-11-23', position: 3, completed_at: '2026-11-23' },
    { id: 'filter', title: 'Lesson 1 · Filtering rows', study_on: '2026-11-30', position: 4, completed_at: '2026-11-30' },
    { id: 'group', title: 'Lesson 2 · Grouping data', study_on: '2026-12-01', position: 5, completed_at: null },
    { id: 'join', title: 'Lesson 3 · Joining tables', study_on: '2026-12-03', position: 6, completed_at: null },
    { id: 'project', title: 'Week 4 project · Clean a sales file', study_on: '2026-12-05', position: 7, completed_at: null },
    { id: 'charts', title: 'Build a chart', study_on: '2026-12-15', position: 8, completed_at: null },
    { id: 'finish', title: 'Final project', study_on: '2026-12-31', position: 9, completed_at: null },
  ],
};
const sampleCourses: Course[] = [
  python,
  { ...python, id: 'speaking', title: 'Public speaking for work', provider: '', learn_milestones: [],
    learn_lessons: [{ id: 'speech', title: 'Outline your first talk', study_on: '2026-12-01', position: 1, completed_at: null }] },
];

/** NO-LIMITS: ?words is the longest link a course can have, ?words=plain as much text without a link. */
const longProvider = (asked: string) => asked === 'plain' ? 'Alhamdulillahirabbilalameen'.repeat(74) : 'https://learn.example.com/' + 'a1b2c3d4'.repeat(246);

export function Component() {
  const { course } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [section, setSection] = useState('learn');
  const selected = sampleCourses.find((item) => item.id === course);
  return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      {course === 'add' ? (
        <AddCourse today={today} back={base} save={async () => { navigate(base + '/python'); }} />
      ) : selected ? (
        <CourseView course={params.has('words') ? { ...selected, provider: longProvider(params.get('words') ?? '') } : selected} today={today} base={base} plan={[
          { day: '2026-11-28', target_minutes: 30, minutes: 26, status: 'met' },
          { day: '2026-12-01', target_minutes: 30, minutes: 0, status: 'planned' },
        ]} />
      ) : (
        <>
          <TabHeader title="Grow" subline="Qur'an, learning and money" unread={0} />
          <Tabs label="Grow sections" tabs={[{ id: 'quran', label: "Qur'an" }, { id: 'learn', label: 'Learn' }, { id: 'money', label: 'Money' }]} value={section} onChange={setSection} />
          {section === 'learn' && <LearnView courses={params.has('empty') ? [] : sampleCourses} base={base} today={today} preview />}
        </>
      )}
      <BottomNav />
    </div>
  );
}
