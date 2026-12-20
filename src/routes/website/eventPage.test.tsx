// EVENTS (#27, Reviewer 20 Dec): the event page. Register free → short form → "You're in" with the WhatsApp group,
// Add to calendar and Add to Google Calendar; no link before registering; an ended event says so.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { EventView } from './EventPage';
import { sampleEvent, sampleRegistered } from '../dev/eventsFixture';

const show = (event = sampleEvent, register = vi.fn(async () => sampleRegistered)) => {
  render(<MemoryRouter><EventView event={event} register={register} /></MemoryRouter>);
  return register;
};

describe('EVENTS: the event page', () => {
  it('EVENTS: opens on the photo, the title and Register free, with no link to the meeting or the group', () => {
    show();
    expect(screen.getByRole('heading', { level: 1, name: 'Goal-Setting Night' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Register free' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { level: 2, name: 'Plan 2027 together' })).toBeTruthy();
    expect(document.querySelector('a[href*="meet."], a[href*="chat.whatsapp.com"]')).toBeNull();
    expect(screen.getByText('Wednesday 30 December · 8:30pm WAT')).toBeTruthy();
  });

  it('EVENTS: asks for each missing field and sends nothing', async () => {
    const register = show();
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(screen.getByText('Add your first name.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('First name'));
    expect(register).not.toHaveBeenCalled();
  });

  it('EVENTS: after registering, shows the WhatsApp group, the calendar links and the Meet link', async () => {
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
    const register = show();
    await userEvent.type(screen.getByLabelText('First name'), 'Aisha');
    await userEvent.type(screen.getByLabelText('WhatsApp number'), '08100000000');
    await userEvent.type(screen.getByLabelText('Email'), 'aisha@example.test');
    expect((screen.getByLabelText('Remind me before it starts') as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText('Tell me about future WMT events') as HTMLInputElement).checked).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(register).toHaveBeenCalledWith(expect.objectContaining({ firstName: 'Aisha', email: 'aisha@example.test', reminder: false, contact: false }));
    const done = await screen.findByRole('status');
    expect(within(done).getByText('You’re in, Aisha.')).toBeTruthy();
    expect(within(done).getByRole('link', { name: 'Join the WhatsApp group' }).getAttribute('href')).toBe(sampleRegistered.whatsapp_link);
    expect(within(done).getByRole('link', { name: 'Add to calendar' }).getAttribute('href'))
      .toBe('https://registration.example.test/v1/events/calendar?key=goal-setting-night-2027&t=' + sampleRegistered.token);
    expect(within(done).getByRole('link', { name: 'Add to Google Calendar' }).getAttribute('href')).toMatch(/^https:\/\/calendar\.google\.com\/calendar\/render\?/);
    expect(within(done).getByRole('link', { name: sampleRegistered.meet_link! })).toBeTruthy();
    vi.unstubAllEnvs();
  });

  it('EVENTS: says why registering failed and keeps the form', async () => {
    show(sampleEvent, vi.fn(async () => { throw new Error('event_closed'); }));
    await userEvent.type(screen.getByLabelText('First name'), 'Aisha');
    await userEvent.type(screen.getByLabelText('WhatsApp number'), '+447700900123');
    await userEvent.type(screen.getByLabelText('Email'), 'aisha@example.test');
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Registration for this event has closed.');
    expect(screen.getByRole('button', { name: 'Register' })).toBeTruthy();
  });

  it('EVENTS: an ended event says so, with no form', () => {
    show({ ...sampleEvent, status: 'closed', ended: true });
    expect(screen.getAllByText('This event has ended').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Register free' })).toBeNull();
    expect(screen.queryByLabelText('First name')).toBeNull();
  });
});
