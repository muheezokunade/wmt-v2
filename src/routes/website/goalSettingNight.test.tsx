// GSN-2027: the /2027 page: the night's details, the countdown, field errors on an empty form, at most two areas,
// and after registering the WhatsApp group and Add to calendar.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { GoalSettingNight } from './GoalSettingNight';

const NOW = Date.parse('2026-12-19T22:00:00Z');
const page = () => render(<MemoryRouter><GoalSettingNight preview now={NOW} /></MemoryRouter>);

describe('GSN-2027: the Goal-Setting Night page', () => {
  it('GSN-2027: shows the date, the four areas and a countdown, with no meeting link', () => {
    const { container } = page();
    expect(screen.getByRole('heading', { level: 1, name: 'Goal-Setting Night' })).toBeTruthy();
    expect(screen.getByText('Wednesday 30 December · 8:00pm WAT')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Starts in 10 days, 21 hours and 0 minutes' })).toBeTruthy();
    for (const area of ['Faith', 'Health', 'Learning', 'Work']) expect(screen.getAllByText(area).length).toBeGreaterThan(0);
    expect(container.innerHTML).not.toMatch(/meet\.google\.com/);
  });

  it('GSN-2027: an empty form says what each field needs and focuses the first', async () => {
    page();
    await userEvent.click(screen.getByRole('button', { name: 'Save my place' }));
    expect(screen.getByText('Add your first name.')).toBeTruthy();
    expect(screen.getByText('Add your last name.')).toBeTruthy();
    expect(screen.getByText('Check your email address.')).toBeTruthy();
    expect(screen.getByText('Choose brother or sister.')).toBeTruthy();
    expect(screen.getByText('Choose at least one area.')).toBeTruthy();
    expect(document.activeElement?.id).toBe('gsn-firstName');
  });

  it('GSN-2027: allows two areas at most', async () => {
    page();
    const areas = screen.getByRole('group', { name: 'Which area matters most to you in 2027?' });
    await userEvent.click(within(areas).getByLabelText('Faith'));
    await userEvent.click(within(areas).getByLabelText('Work'));
    expect((within(areas).getByLabelText('Health') as HTMLInputElement).disabled).toBe(true);
  });

  it('GSN-2027: after registering, the WhatsApp group and Add to calendar', async () => {
    page();
    await userEvent.type(screen.getByLabelText('First name'), 'Aisha');
    await userEvent.type(screen.getByLabelText('Last name'), 'Bello');
    await userEvent.type(screen.getByLabelText('Email'), 'aisha@example.test');
    await userEvent.type(screen.getByLabelText('WhatsApp number'), '08100000000');
    await userEvent.click(screen.getByLabelText('Sister'));
    await userEvent.click(screen.getByLabelText('Learning'));
    await userEvent.click(screen.getByRole('button', { name: 'Save my place' }));
    expect(await screen.findByText('Your place is saved')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Join the WhatsApp group' }).getAttribute('href')).toMatch(/^https:\/\/chat\.whatsapp\.com\//);
    expect(screen.getByRole('link', { name: 'Add to calendar' }).getAttribute('href')).toBe('/events/gsn-2027.ics');
  });
});
