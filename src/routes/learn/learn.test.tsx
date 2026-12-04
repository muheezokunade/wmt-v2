// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { courseProgress, courseWeek, type Course } from '../../lib/learn';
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
});
