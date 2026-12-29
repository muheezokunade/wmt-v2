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
