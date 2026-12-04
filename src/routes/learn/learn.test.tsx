// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { courseProgress, courseWeek, lessonDates, type Course } from '../../lib/learn';
import { AddCourseForm } from './Forms';
import { CourseView } from './Course';
import { LearnView } from './Learn';

afterEach(cleanup);

const course: Course = {
  id: 'c1', title: 'Data skills', provider: 'Example school', starts_on: '2026-12-07',
  learn_schedules: [{ frequency: 1, weekdays: [1], target_minutes: 30, due_time: '21:00', effective_on: '2026-12-07' }],
  learn_breaks: [], learn_milestones: [],
  learn_lessons: [
    { id: 'later', position: 3, title: 'Present the results', study_on: '2026-12-15', completed_at: null },
    { id: 'first', position: 1, title: 'Collect data', study_on: '2026-12-08', completed_at: '2026-12-08' },
    { id: 'next', position: 2, title: 'Clean the data', study_on: '2026-12-09', completed_at: null },
  ],
};

describe('Learn', () => {
  it('uses lesson order, counts completion and places lessons into course weeks', () => {
    const progress = courseProgress(course);
    expect(progress.percent).toBe(33);
    expect(progress.next?.title).toBe('Clean the data');
    expect(courseWeek(course.starts_on, '2026-12-14')).toBe(2);
  });

  it('shows a ring for the course and links to the next unfinished lesson', () => {
    render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LearnView base="/grow/learn" courses={[course]} today="2026-12-08" />
    </MemoryRouter>);
    expect(screen.getByRole('img', { name: 'Data skills progress: 33%' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Continue lesson' }).getAttribute('href')).toBe('/grow/learn/c1#lesson-next');
  });

  it('shows current-week lessons, the next lesson and the completion state', () => {
    const { rerender } = render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <CourseView base="/grow/learn" course={course} plan={[]} today="2026-12-08" />
    </MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Week 1 lessons' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue: Clean the data' })).toBeTruthy();
    const completed = { ...course, learn_lessons: course.learn_lessons.map((lesson) => ({ ...lesson, completed_at: '2026-12-08' })) };
    rerender(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <CourseView base="/grow/learn" course={completed} plan={[]} today="2026-12-08" />
    </MemoryRouter>);
    expect(screen.getByRole('progressbar', { name: 'Course completion' }).getAttribute('aria-valuenow')).toBe('100');
    expect(screen.getByRole('heading', { name: 'Course finished' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Continue:/ })).toBeNull();
  });

  it('suggests lesson dates on the study days from the start (live test, 4 Dec)', () => {
    // Fri 4 Dec 2026, Tue (2) and Sat (6): Sat 5, Tue 8, Sat 12.
    expect(lessonDates('2026-12-04', [2, 6], 3)).toEqual(['2026-12-05', '2026-12-08', '2026-12-12']);
    // A start that is a study day is the first lesson.
    expect(lessonDates('2026-12-08', [2, 6], 1)).toEqual(['2026-12-08']);
    // No study days yet: the start.
    expect(lessonDates('2026-12-04', [], 2)).toEqual(['2026-12-04', '2026-12-04']);
    expect(lessonDates('', [2], 1)).toEqual(['']);
  });

  it('moves the first lesson to the first study day, and keeps a date the member picked', async () => {
    const user = userEvent.setup();
    render(<AddCourseForm today="2026-12-04" save={async () => undefined} />);
    const first = () => screen.getAllByLabelText('Planned lesson date')[0] as HTMLInputElement;
    expect(first().value).toBe('2026-12-04');
    await user.click(screen.getByRole('checkbox', { name: 'Tue' }));
    await user.click(screen.getByRole('checkbox', { name: 'Sat' }));
    expect(first().value).toBe('2026-12-05');
    await user.click(screen.getByRole('button', { name: 'Add a lesson' }));
    expect((screen.getAllByLabelText('Planned lesson date')[1] as HTMLInputElement).value).toBe('2026-12-08');
    // A date the member typed stays put when the plan changes.
    await user.clear(first());
    await user.type(first(), '2026-12-06');
    await user.click(screen.getByRole('checkbox', { name: 'Sat' }));
    expect(first().value).toBe('2026-12-06');
  });
});
