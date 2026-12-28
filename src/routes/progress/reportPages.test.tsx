import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { sampleProgress } from '../../lib/myProgress/sample';
import { ReportPages } from './ReportPages';
import { reportMonth } from './MyProgress';

afterEach(cleanup);
const pages = () => screen.getAllByRole('region');

it('MY-PROGRESS: six pages with the drawing’s words, numbered 1 to 6', () => {
  render(<ReportPages rows={sampleProgress()} />);
  expect(pages().map((p) => within(p).getByRole('heading', { level: 2 }).textContent)).toEqual([
    'Maryam, this was your January', 'You had 13 perfect days', 'Fridays are your hardest day',
    'Your strongest goal: read 2 pages of Qur’an', 'A long way since August', 'One thing to carry into February',
  ]);
  expect(screen.getByText('3 days more than December. Maa shaa Allaah.')).toBeTruthy();
  expect(document.body.textContent).toContain('Maa\u00a0shaa\u00a0Allaah');
  expect(document.body.textContent).toContain('in\u00a0shaa\u00a0Allaah');
  expect(screen.getByText('days counted since August')).toBeTruthy();
  expect(screen.getByText('15 of 19')).toBeTruthy();
  expect(screen.getByText('6 of 6')).toBeTruthy();
  expect(screen.getByText('Only you can see this report, unless you share it.')).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/excus|hasanat|reward|coach|rank/i);
});

it('MY-PROGRESS: the first month has no comparisons and no page 5 (rule 10)', () => {
  render(<ReportPages rows={sampleProgress('first')} />);
  expect(pages()).toHaveLength(5);
  expect(screen.getByText('5 of 5')).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/more than December|compared with|Up from|Down from|since August/);
  expect(screen.getByText('Your goals')).toBeTruthy();
});

it('MY-PROGRESS: a hard month leads with the days that counted (rule 4)', () => {
  render(<ReportPages rows={sampleProgress('hard')} />);
  expect(within(pages()[0]!).getByText(/days? you showed up for\.$/)).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/fail/i);
});

it('MY-PROGRESS: twelve days in, no weekday is named (rule 3)', () => {
  render(<ReportPages rows={sampleProgress('part')} />);
  expect(within(pages()[2]!).getByRole('heading', { level: 2 }).textContent).toBe('Your days of the week');
});

it('MY-PROGRESS: the report is for last month unless the address names one', () => {
  expect(reportMonth(undefined, new Date('2027-02-03T10:00:00Z'))).toBe('2027-01-01');
  expect(reportMonth(undefined, new Date('2027-01-03T10:00:00Z'))).toBe('2026-12-01');
  expect(reportMonth('2026-11')).toBe('2026-11-01');
  expect(reportMonth('2026-13', new Date('2027-02-03T10:00:00Z'))).toBe('2027-01-01');
});

it('MY-PROGRESS: the two streak labels (Reviewer, #830 13:29)', () => {
  render(<ReportPages rows={sampleProgress()} />);
  expect(screen.getByText('Longest run in January')).toBeTruthy();
  expect(screen.getByText('Your longest streak')).toBeTruthy();
});

// PRAYERS-APART (Reviewer, #830 28 Dec 00:59 and 02:18): January's report for someone here since before the start date.
const lines = () => [...document.querySelectorAll('section[aria-labelledby="mp-5"] svg[role=img] path')].map((e) => e.getAttribute('d')!).filter((d) => !d.includes('H') && !d.includes('Z'));

it('MY-PROGRESS: across the start date, goals still compared, the history not, and the line says what a day needs', () => {
  render(<ReportPages rows={sampleProgress('month', true)} standard={75} />);
  expect(pages()).toHaveLength(6);
  // Page 4: an action against itself is as true across the date.
  expect(screen.getByText('Your goals, compared with December')).toBeTruthy();
  expect(document.body.textContent).toMatch(/(Up|Down) from \d+%/);
  // Page 5: days that counted are not set against an earlier month.
  expect(screen.getByText('Since January, a day counts with all five prayers and 75% of your own actions.')).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/A long way|In your first month|your % is/);
  expect(screen.getByText(/^This month, \d+% of your days counted\.$/)).toBeTruthy();
  for (const p of document.querySelectorAll('p')) expect(p.textContent!.trim()).not.toBe('');
});

it('MY-PROGRESS: across the start date the history line stops at December, and January stands as its own dot', () => {
  const first = render(<ReportPages rows={sampleProgress('month', true)} standard={80} />);
  const drawn = lines();
  expect(drawn).toHaveLength(1);
  expect(drawn[0]).not.toMatch(/(^|L)336 /); // January sits at x 336, the last of six months
  expect(document.querySelectorAll('section[aria-labelledby="mp-5"] svg[role=img] circle')).toHaveLength(6);
  first.unmount();
  render(<ReportPages rows={sampleProgress()} standard={80} />);
  expect(lines().some((d) => /L336 /.test(d))).toBe(true);
});

it('MY-PROGRESS: the line waits for the group’s standard rather than guess it', () => {
  render(<ReportPages rows={sampleProgress('month', true)} />);
  expect(screen.queryByText(/a day counts with all five prayers/)).toBeNull();
});

it('MY-PROGRESS: someone new on 1 January sees the same report as any first month, with no line about the change', () => {
  render(<ReportPages rows={{ ...sampleProgress('first', true) }} standard={80} />);
  expect(pages()).toHaveLength(5);
  expect(screen.queryByText(/a day counts with all five prayers/)).toBeNull();
});

it('MY-PROGRESS: without a start date, the history page is as before', () => {
  render(<ReportPages rows={sampleProgress()} standard={80} />);
  expect(screen.queryByText(/a day counts with all five prayers/)).toBeNull();
  expect(screen.getByText(/^In your first month, \d+% of your days counted\. This month it was \d+%\.$/)).toBeTruthy();
});
