// EVENTS (#27, Reviewer 20 Dec) and EVENTS-DESIGN (Muheez, 20 Dec): the event page. The first screen registers
// (first name, WhatsApp, email, Register free) under "N people are going"; afterwards the same place says "You're in"
// with the Meet link, Add to calendar and the WhatsApp group. No link to either before registering; an ended event says so.
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventView } from './EventPage';
import { dayOfMonth, timesElsewhere } from '../../lib/eventWhen';
import { sampleEvent, sampleGoing, sampleRegistered } from '../dev/eventsFixture';
import type { EventGoing } from '../../lib/events';

const show = (event = sampleEvent, register = vi.fn(async () => sampleRegistered), going: EventGoing | null = sampleGoing) => {
  render(<MemoryRouter><EventView event={event} register={register} going={going} /></MemoryRouter>);
  return register;
};
const form = () => screen.getByRole('form', { name: 'Register for Goal-Setting Night' });
const submit = () => userEvent.click(within(form()).getByRole('button', { name: 'Register free' }));

afterEach(() => vi.unstubAllEnvs());

describe('EVENTS: the event page', () => {
  it('EVENTS-DESIGN: the first screen has the title, the date, the subline and the form, with no meeting or group link', () => {
    show();
    expect(screen.getByRole('heading', { level: 1, name: 'Goal-Setting Night' })).toBeTruthy();
    expect(screen.getByText('Wednesday 30 December · 8:30pm WAT')).toBeTruthy();
    expect(screen.getByText('Online · Free · One hour')).toBeTruthy();
    expect(within(form()).getByLabelText('First name')).toBeTruthy();
    expect(within(form()).getByLabelText('WhatsApp number')).toBeTruthy();
    expect(within(form()).getByLabelText('Email')).toBeTruthy();
    expect(screen.queryByLabelText('Remind me before it starts')).toBeNull();
    expect(document.querySelector('a[href*="meet."], a[href*="chat.whatsapp.com"]')).toBeNull();
  });

  it('EVENTS-DESIGN: shows how many are going from ten, with the latest four initials', () => {
    show();
    expect(screen.getByText('48 people are going')).toBeTruthy();
    expect(screen.getByText('A').closest('[aria-hidden="true"]')).toBeTruthy();
  });

  it('EVENTS-DESIGN: hides the count below ten, and when it hasn’t loaded', () => {
    show(sampleEvent, undefined, { going: 9, initials: ['A'] });
    expect(screen.queryByText(/people are going/)).toBeNull();
  });

  it('EVENTS-DESIGN: the later scenes, the pillars and the start time elsewhere', () => {
    show();
    expect(screen.getByRole('heading', { level: 2, name: 'Plan 2027 together' })).toBeTruthy();
    const pillars = screen.getByRole('list', { name: 'Areas of life' });
    expect(within(pillars).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Faith', 'Health', 'Learning', 'Work']);
    expect(screen.getByRole('link', { name: 'Read our manifesto' }).getAttribute('href')).toBe('/manifesto');
    expect(screen.getByRole('link', { name: 'Add to calendar' }).getAttribute('href')).toMatch(/^https:\/\/calendar\.google\.com\/calendar\/render\?/);
    expect(screen.getByText('7:30pm London · 10:30pm Riyadh · 11:30pm Dubai · 2:30pm New York')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Register free' })).toHaveLength(4);
  });

  it('EVENTS: asks for each missing field and sends nothing', async () => {
    const register = show();
    await submit();
    expect(screen.getByText('Add your first name.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('First name'));
    expect(register).not.toHaveBeenCalled();
  });

  it('EVENTS-DESIGN: after registering, the first screen shows the Meet link, the calendar and the WhatsApp group', async () => {
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
    const register = show();
    await userEvent.type(screen.getByLabelText('First name'), 'Aisha');
    await userEvent.type(screen.getByLabelText('WhatsApp number'), '08100000000');
    await userEvent.type(screen.getByLabelText('Email'), 'aisha@example.test');
    await submit();
    expect(register).toHaveBeenCalledWith(expect.objectContaining({ firstName: 'Aisha', email: 'aisha@example.test', reminder: false, contact: false }));
    const done = await screen.findByRole('status');
    expect(within(done).getByRole('heading', { name: 'You’re in, Aisha. See you on the 30th.' })).toBeTruthy();
    expect(within(done).getByRole('link', { name: 'Join the WhatsApp group' }).getAttribute('href')).toBe(sampleRegistered.whatsapp_link);
    expect(within(done).getByRole('link', { name: 'Add to calendar' }).getAttribute('href'))
      .toBe('https://registration.example.test/v1/events/calendar?key=goal-setting-night-2027&t=' + sampleRegistered.token);
    expect(within(done).getByRole('link', { name: 'Or add to Google Calendar' }).getAttribute('href')).toMatch(/^https:\/\/calendar\.google\.com\/calendar\/render\?/);
    expect(within(done).getByRole('link', { name: 'meet.example.test/sample' }).getAttribute('href')).toBe(sampleRegistered.meet_link);
    expect(document.activeElement).toBe(done);
    expect(screen.getAllByRole('button', { name: 'You’re registered' })).toHaveLength(3);
    expect(screen.getAllByRole('link', { name: 'Join the WhatsApp group' })).toHaveLength(2);
  });

  it('EVENTS: says why registering failed and keeps the form', async () => {
    show(sampleEvent, vi.fn(async () => { throw new Error('event_closed'); }));
    await userEvent.type(screen.getByLabelText('First name'), 'Aisha');
    await userEvent.type(screen.getByLabelText('WhatsApp number'), '+447700900123');
    await userEvent.type(screen.getByLabelText('Email'), 'aisha@example.test');
    await submit();
    expect((await screen.findByRole('alert')).textContent).toBe('Registration for this event has closed.');
    expect(within(form()).getByRole('button', { name: 'Register free' })).toBeTruthy();
  });

  it('M-22: an event that’s over says so and leads to WMT 2027, without its own scenes', () => {
    show({ ...sampleEvent, starts_at: '2020-01-01T19:30:00Z', ends_at: '2020-01-01T20:30:00Z', ended: true });
    expect(screen.getByText('This event has ended.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Join WMT 2027' }).getAttribute('href')).toBe('/join/2027');
    expect(screen.queryByRole('button', { name: 'Register free' })).toBeNull();
    expect(screen.queryByLabelText('First name')).toBeNull();
    expect(screen.queryByText('Start on 1 January')).toBeNull();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
  });

  it('EVENT-RECORDING: an ended event with a recording leads to it; one that is only closed early does not', () => {
    show({ ...sampleEvent, starts_at: '2020-01-01T19:30:00Z', ends_at: '2020-01-01T20:30:00Z', ended: true, has_recording: true });
    expect(screen.getByRole('link', { name: 'Watch the recording' }).getAttribute('href')).toBe('/events/' + sampleEvent.key + '/recording');
    cleanup();
    show({ ...sampleEvent, starts_at: '2099-01-01T19:30:00Z', ends_at: '2099-01-01T20:30:00Z', status: 'closed', ended: true, has_recording: true });
    expect(screen.queryByRole('link', { name: 'Watch the recording' })).toBeNull();
  });
  it('M-22: closed early, before the event, says registration is closed, not that it has ended', () => {
    show({ ...sampleEvent, starts_at: '2099-01-01T19:30:00Z', ends_at: '2099-01-01T20:30:00Z', status: 'closed', ended: true });
    expect(screen.getByText('Registration is closed.')).toBeTruthy();
    expect(screen.queryByText(/has ended/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Join WMT 2027' })).toBeTruthy();
  });

  it('EVENTS-DESIGN: the day of the month and the times elsewhere follow the event', () => {
    expect(dayOfMonth('2026-12-30T19:30:00Z')).toBe('the 30th');
    expect(dayOfMonth('2027-02-01T19:00:00Z')).toBe('the 1st');
    expect(dayOfMonth('2027-02-12T19:00:00Z')).toBe('the 12th');
    expect(dayOfMonth('2027-02-22T19:00:00Z')).toBe('the 22nd');
    expect(timesElsewhere('2027-06-10T19:00:00Z')).toEqual(['8pm London', '10pm Riyadh', '11pm Dubai', '3pm New York']);
  });
});
