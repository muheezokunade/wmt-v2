// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { courseLink, courseProgress, courseWeek, lessonDates, nextStudyDay, studyDayLine, type Course } from '../../lib/learn';
import { AddCourse } from './AddCourse';
import { CourseView } from './Course';
import { LearnView } from './Learn';
import { saveProblem } from './formValues';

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

  it('shows how far the course is and links to the next unfinished lesson', () => {
    render(<MemoryRouter>
      <LearnView base="/grow/learn" courses={[course]} today="2026-12-08" />
    </MemoryRouter>);
    expect(screen.getByRole('progressbar', { name: 'Course progress' }).getAttribute('aria-valuenow')).toBe('33');
    expect(screen.getByRole('link', { name: 'Continue lesson' }).getAttribute('href')).toBe('/grow/learn/c1#lesson-next');
  });

  it('shows current-week lessons, the next lesson and the completion state', () => {
    const { rerender } = render(<MemoryRouter>
      <CourseView base="/grow/learn" course={course} plan={[]} today="2026-12-08" />
    </MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Week 1 lessons' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue: Clean the data' })).toBeTruthy();
    const completed = { ...course, learn_lessons: course.learn_lessons.map((lesson) => ({ ...lesson, completed_at: '2026-12-08' })) };
    rerender(<MemoryRouter>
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

  const steps = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.type(screen.getByRole('textbox', { name: 'Course name' }), 'Data skills');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Sat' }));
    await user.click(screen.getByRole('button', { name: 'Tue' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
  };

  it('M-17: adds a course in three steps, and works out how many days a week from the days', async () => {
    const user = userEvent.setup();
    const save = vi.fn(async () => undefined);
    render(<MemoryRouter><AddCourse today="2026-12-04" back="/grow/learn" save={save} /></MemoryRouter>);
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();
    await steps(user);
    expect(screen.getByText('Step 3 of 3')).toBeTruthy();
    await user.type(screen.getByRole('textbox', { name: 'First lesson' }), 'Collect data');
    await user.click(screen.getByRole('button', { name: 'Save course' }));
    expect(save).toHaveBeenCalledExactlyOnceWith('create_learn_course', {
      p_title: 'Data skills', p_provider: '', p_starts_on: '2026-12-04', p_frequency: 2, p_weekdays: [2, 6], p_target_minutes: 30, p_due_time: '21:00',
      p_lessons: [{ title: 'Collect data', study_on: '2026-12-05' }],
    });
  });

  it('M-17: says what is missing under its own field, goes there, and saves nothing', async () => {
    const user = userEvent.setup();
    const save = vi.fn(async () => undefined);
    render(<MemoryRouter><AddCourse today="2026-12-04" back="/grow/learn" save={save} /></MemoryRouter>);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    const name = screen.getByRole('textbox', { name: 'Course name' });
    expect(document.activeElement).toBe(name);
    expect(document.getElementById(name.getAttribute('aria-describedby')!)?.textContent).toBe('Give the course a name.');
    await user.type(name, 'Data skills');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Choose at least one day.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Mon' }));
    // The message goes as soon as it stops being true, and what they're doing keeps the focus.
    await user.click(screen.getByRole('button', { name: 'Tue' }));
    expect(screen.queryByText('Choose at least one day.')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Tue' }));
    // Back keeps what was typed.
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect((screen.getByRole('textbox', { name: 'Course name' }) as HTMLInputElement).value).toBe('Data skills');
    expect(save).not.toHaveBeenCalled();
  });

  it('dates each lesson on a study day, keeps a date the member picked, and says when a save fails', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><AddCourse today="2026-12-04" back="/grow/learn" save={async () => { throw new Error('offline'); }} /></MemoryRouter>);
    await steps(user);
    const date = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
    expect(date('First lesson date').value).toBe('2026-12-05');
    await user.click(screen.getByRole('button', { name: 'Add another lesson' }));
    expect(date('Lesson 2 date').value).toBe('2026-12-08');
    await user.clear(date('First lesson date'));
    await user.type(date('First lesson date'), '2026-12-06');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Sat' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(date('First lesson date').value).toBe('2026-12-06');
    expect(date('Lesson 2 date').value).toBe('2026-12-15');
    await user.type(screen.getByRole('textbox', { name: 'First lesson' }), 'Collect data');
    await user.type(screen.getByRole('textbox', { name: 'Lesson 2' }), 'Clean the data');
    await user.click(screen.getByRole('button', { name: 'Save course' }));
    expect((await screen.findByRole('alert')).textContent).toBe('We couldn’t save that. Check your connection and try again.');
    expect((screen.getByRole('button', { name: 'Save course' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('N-76: with no course, the screen opens on Add a course', () => {
    render(<MemoryRouter><LearnView base="/grow/learn" courses={[]} today="2026-12-08" /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Bring a course you’re already taking' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Add a course' }).map((a) => a.getAttribute('href'))).toEqual(['/grow/learn/add']);
  });

  it('N-77: one short line under the bar, the course in the hero isn’t listed again, and there is a way to add another', () => {
    const other = { ...course, id: 'c2', title: 'Public speaking', learn_lessons: [course.learn_lessons[2]!] };
    render(<MemoryRouter><LearnView base="/grow/learn" courses={[course, other]} today="2026-12-08" /></MemoryRouter>);
    expect(screen.getByText('33% done · next study day Mon')).toBeTruthy();
    expect(screen.getAllByText('Data skills')).toHaveLength(1);
    expect(screen.getByText(/0 of 1 lesson · Next up/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add a course' }).getAttribute('href')).toBe('/grow/learn/add');
  });

  it('counts study days from the day the course starts, with the date once it is a week or more away', () => {
    const later = { ...course, starts_on: '2027-01-12', learn_schedules: [{ ...course.learn_schedules[0]!, weekdays: [2] }] };
    expect(nextStudyDay(later, '2026-12-22')).toBe('2027-01-12'); // both Tuesdays
    render(<MemoryRouter><LearnView base="/grow/learn" courses={[later]} today="2026-12-22" /></MemoryRouter>);
    expect(screen.getByText(/next study day Tue 12 Jan$/)).toBeTruthy();
    // After a long break too.
    expect(nextStudyDay({ ...course, learn_breaks: [{ starts_on: '2026-12-14', ends_on: '2027-02-28' }] }, '2026-12-14')).toBe('2027-03-01');
    expect([studyDayLine('2026-12-22', '2026-12-22'), studyDayLine('2026-12-28', '2026-12-22'), studyDayLine('2026-12-29', '2026-12-22')])
      .toEqual(['study day today', 'next study day Mon', 'next study day Tue 29 Dec']);
  });

  it('the phone’s own Back goes to the step before, with what was typed', async () => {
    const user = userEvent.setup();
    const router = createMemoryRouter([{ path: '/grow/learn', element: <p>Learn</p> },
      { path: '/grow/learn/add', element: <AddCourse today="2026-12-04" back="/grow/learn" save={async () => undefined} /> }], { initialEntries: ['/grow/learn', '/grow/learn/add'] });
    render(<RouterProvider router={router} />);
    await steps(user);
    expect(screen.getByText('Step 3 of 3')).toBeTruthy();
    await act(() => router.navigate(-1));
    expect(screen.getByText('Step 2 of 3')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sat' }).getAttribute('aria-pressed')).toBe('true');
    await act(() => router.navigate(-1));
    expect((screen.getByRole('textbox', { name: 'Course name' }) as HTMLInputElement).value).toBe('Data skills');
    await act(() => router.navigate(-1));
    expect(screen.getByText('Learn')).toBeTruthy();
  });

  it('a link that is too long is said under its field, never cut short', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><AddCourse today="2026-12-04" back="/grow/learn" save={async () => undefined} /></MemoryRouter>);
    const long = 'https://example.com/' + 'a'.repeat(2000);
    await user.type(screen.getByRole('textbox', { name: 'Course name' }), 'Data skills');
    const link = screen.getByRole('textbox', { name: /^School, app or link/ }) as HTMLInputElement;
    await user.click(link);
    await user.paste(long);
    expect(link.value).toBe(long);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();
    expect(document.getElementById(link.getAttribute('aria-describedby')!)?.textContent).toMatch(/^Use 2,?000 characters or fewer/);
  });

  it('a break can’t end before it starts, and only a lost connection is blamed on the connection', async () => {
    render(<MemoryRouter><CourseView base="/grow/learn" course={course} plan={[]} today="2026-12-08" save={async () => undefined} /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('First day off'), { target: { value: '2026-12-20' } });
    expect((screen.getByLabelText('Last day off') as HTMLInputElement).min).toBe('2026-12-20');
    expect(saveProblem({ code: '23514', message: 'violates check constraint' })).toBe('We couldn’t save that. Check what you entered and try again.');
    expect(saveProblem(new TypeError('Failed to fetch'))).toBe('We couldn’t save that. Check your connection and try again.');
  });

  it('skips a provider break for the next study day, and only opens a real web address', () => {
    expect(nextStudyDay(course, '2026-12-07')).toBe('2026-12-07');
    expect(nextStudyDay({ ...course, learn_breaks: [{ starts_on: '2026-12-10', ends_on: '2026-12-16' }] }, '2026-12-08')).toBe('2026-12-21');
    expect(nextStudyDay({ ...course, learn_schedules: [] }, '2026-12-08')).toBeNull();
    expect(courseLink('https://example.com/data')?.hostname).toBe('example.com');
    expect(courseLink('www.example.com')?.href).toBe('https://www.example.com/');
    for (const text of ['Example school', '', 'javascript:alert(1)', 'http://']) expect(courseLink(text)).toBeNull();
  });
});
