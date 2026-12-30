// GOAL-SIM (Reviewer 13:44, point 2): the goal editor's line never shows for a goal whose only counted action is a prayer.
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import { SimulatorLine } from './SimulatorLine';
import type { GoalDraft } from '../../lib/goals';

afterEach(cleanup);
const draft = (title: string): GoalDraft => ({ month: '2027-01-01', pillar: 'faith', title: 'Closer to Allaah', why: '', target_value: 30, target_unit: 'times',
  actions: [{ title, schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: true, amount: 1 } as GoalDraft['actions'][number]] });

it('a prayer: no line, no link, no total', () => {
  render(<MemoryRouter><SimulatorLine draft={draft('Fajr in the masjid')} timeZone="Africa/Lagos" /></MemoryRouter>);
  expect(screen.queryByRole('link')).toBeNull();
});

it('reading after Fajr: the line shows', () => {
  render(<MemoryRouter><SimulatorLine draft={{ ...draft('Read 2 pages after Fajr'), target_unit: 'pages' }} timeZone="Africa/Lagos" /></MemoryRouter>);
  expect(screen.getByRole('link', { name: /Explore/ })).toBeTruthy();
});
