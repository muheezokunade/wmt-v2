import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { storyWeek, type WeeklyStory } from '../../lib/weeklyStory';
import { weeklyStoryCard } from '../../lib/weeklyStoryCard';
import { Story } from './Story';

const story: WeeklyStory = {
  week_start: '2026-11-30', week_end: '2026-12-06', days_on_track: 5, average: 84,
  best_day: '2026-12-01', prayers_done: 0, prayers_total: 0, has_family: false,
  family_average: null, best_moment: 'Private gratitude.',
};
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

it('formats weeks crossing a month and shares only the member’s weekly score', () => {
  expect(storyWeek(story.week_start, story.week_end)).toBe('30 Nov to 6 Dec');
  expect(weeklyStoryCard(story)).toEqual({
    sky: 'dusk', label: 'MY WEEK · 30 NOV TO 6 DEC', value: '5', line: 'days on track this week.', stats: [{ value: '84%', label: 'my average' }],
  });
});

it('progresses through five cards and reopens answers for the same member and week', () => {
  const open = (key: string) => render(<MemoryRouter><Story story={story} back="/today" storageKey={key} /></MemoryRouter>);
  const first = open('story-this-week');
  expect(screen.getByText('5')).toBeTruthy();
  for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: /^Next$/ }));
  fireEvent.change(screen.getByLabelText('What worked?'), { target: { value: 'Found time to walk.' } });
  fireEvent.click(screen.getByRole('button', { name: /^Next$/ }));
  expect(screen.getByRole('link', { name: 'Done' }).getAttribute('href')).toBe('/today');
  first.unmount();
  open('story-this-week');
  fireEvent.click(screen.getByRole('button', { name: /card 4/i }));
  expect(screen.getByLabelText('What worked?')).toHaveProperty('value', 'Found time to walk.');
});

it('N-28: the first card says "2 of 3 days on track" in one line, the best day after it, and draws the seven days', async () => {
  const loadDays = vi.fn().mockResolvedValue([
    { day: '2026-11-30', status: 'met' }, { day: '2026-12-01', status: 'perfect' }, { day: '2026-12-02', status: 'missed' },
  ]);
  render(<MemoryRouter><Story story={{ ...story, days_on_track: 2 }} back="/today" loadDays={loadDays} /></MemoryRouter>);
  // TEN-DAYS: out of the days that counted, not out of 7: someone who started on Thursday had four.
  expect((await screen.findByText(/of 3 days on track/)).closest('p')?.textContent).toBe('2 of 3 days on track');
  expect(screen.getByText('Your best day was Tuesday.')).toBeTruthy();
  const dots = await screen.findByRole('list', { name: 'Your seven days' });
  expect([...dots.querySelectorAll('li')].map((li) => li.getAttribute('aria-label'))).toEqual([
    'Monday: on track', 'Tuesday: on track', 'Wednesday: missed', 'Thursday: not tracked', 'Friday: not tracked', 'Saturday: not tracked', 'Sunday: not tracked',
  ]);
  expect(loadDays).toHaveBeenCalledTimes(1);
  // N-19: the close button is a 44 px target with a drawn mark.
  expect(screen.getByRole('link', { name: 'Close weekly story' }).querySelector('svg')).not.toBeNull();
});

it('N-19: a week with nothing tracked says so, and offers no Share', () => {
  render(<MemoryRouter><Story story={{ ...story, days_on_track: 0, average: null, best_day: null }} back="/today" /></MemoryRouter>);
  expect(screen.getByText('Nothing was tracked this week.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Next' })).toBeTruthy();
});

it('N-19: a week that closed at 0% is said, and not offered as something to share', () => {
  render(<MemoryRouter><Story story={{ ...story, days_on_track: 0, average: 0, best_day: null }} back="/today" /></MemoryRouter>);
  expect(screen.getByText('0% average across your tracked days.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
  cleanup();
  render(<MemoryRouter><Story story={{ ...story, days_on_track: 0, average: 20 }} back="/today" /></MemoryRouter>);
  expect(screen.getByRole('button', { name: 'Share' })).toBeTruthy();
});

// STORY-APART (997560, Reviewer #830 28 Dec 03:28): from the prayers' start date.
const apart: WeeklyStory = {
  ...story, week_start: '2026-12-28', week_end: '2027-01-02', days_on_track: 4, average: 85, best_day: '2026-12-29',
  prayers_done: 29, prayers_total: 30, days_tracked: 6, prayers_apart: true,
};

it('STORY-APART: the first week from the start date draws its six days, Monday to Saturday, and says "prayers"', async () => {
  const loadDays = vi.fn().mockResolvedValue([
    { day: '2026-12-28', status: 'met' }, { day: '2026-12-29', status: 'perfect' }, { day: '2026-12-30', status: 'met' },
    { day: '2026-12-31', status: 'missed' }, { day: '2027-01-01', status: 'missed' }, { day: '2027-01-02', status: 'perfect' },
  ]);
  render(<MemoryRouter><Story story={apart} back="/today" loadDays={loadDays} /></MemoryRouter>);
  expect((await screen.findByText(/of 6 days on track/)).closest('p')?.textContent).toBe('4 of 6 days on track');
  const dots = await screen.findByRole('list', { name: 'Your six days' });
  expect([...dots.querySelectorAll('li')].map((li) => li.getAttribute('aria-label')!.split(':')[0])).toEqual(
    ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);
  expect(screen.getByText('29 of 30 prayers ticked.')).toBeTruthy();
  expect(screen.queryByText(/prayer actions/)).toBeNull();
});

it('STORY-APART: after it, Sunday to Saturday, seven dots', async () => {
  const loadDays = vi.fn().mockResolvedValue([]);
  render(<MemoryRouter><Story story={{ ...apart, week_start: '2027-01-03', week_end: '2027-01-09', days_tracked: 7 }} back="/today" loadDays={loadDays} /></MemoryRouter>);
  const dots = await screen.findByRole('list', { name: 'Your seven days' });
  expect(dots.querySelector('li')?.getAttribute('aria-label')).toBe('Sunday: not tracked');
});

it('STORY-APART: a tracked week with no average (every day missed for a prayer) isn\'t "Nothing was tracked"', () => {
  render(<MemoryRouter><Story story={{ ...apart, days_on_track: 0, average: null, best_day: null }} back="/today" /></MemoryRouter>);
  expect(screen.queryByText('Nothing was tracked this week.')).toBeNull();
  expect(screen.queryByText(/average across/)).toBeNull();
  expect(screen.queryByText(/best day/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
});

it('STORY-APART: before the start date, "prayer actions" as before', () => {
  render(<MemoryRouter><Story story={{ ...story, prayers_done: 30, prayers_total: 35 }} back="/today" /></MemoryRouter>);
  expect(screen.getByText('30 of 35 prayer actions ticked.')).toBeTruthy();
});

it('STORY-APART: the share card draws the six days too', () => {
  const card = weeklyStoryCard(apart, [{ day: '2026-12-28', status: 'met' }, { day: '2026-12-29', status: 'perfect' }, { day: '2026-12-30', status: 'met' },
    { day: '2026-12-31', status: 'missed' }, { day: '2027-01-01', status: 'missed' }, { day: '2027-01-02', status: 'perfect' }]);
  expect(card.label).toBe('MY WEEK · 28 DEC TO 2 JAN');
  expect(card.unit).toBe('/6');
  expect(card.visual).toEqual({ kind: 'week', days: 'MTWTFS'.split('').map((letter, i) => ({ letter, day: [3, 4].includes(i) ? 'missed' : 'on' })) });
});
