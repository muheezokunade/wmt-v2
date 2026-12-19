// GSN-2027: the Goal-Setting Night form's checks, what goes to the Worker, the countdown, the calendar file, and the
// admin list's search and CSV.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkEventForm, countdown, emptyEventForm, gsnCalendarFile, registerForEvent, registrationsCsv, searchRegistrations,
  type EventForm, type EventRegistration,
} from './events';

const good: EventForm = {
  firstName: ' Aisha ', lastName: 'Bello', email: ' Aisha@Example.test ', phone: '0810 000 0000', gender: 'sister',
  pillars: ['faith', 'work'], reminder: true, contact: false,
};
const rows: EventRegistration[] = [
  { first_name: 'Aisha', last_name: 'Bello', email: 'aisha@example.test', whatsapp: '+2348100000000', gender: 'sister',
    pillars: ['faith', 'work'], reminder_ok: true, contact_ok: false, source: 'web', created_at: '2026-12-20T10:00:00Z' },
  { first_name: 'Musa', last_name: '=Sum', email: 'musa@example.test', whatsapp: '+447700900123', gender: 'brother',
    pillars: ['health'], reminder_ok: false, contact_ok: true, source: 'import', created_at: '2026-12-01T10:00:00Z' },
];
afterEach(() => vi.unstubAllEnvs());

describe('GSN-2027: form validation', () => {
  it('GSN-2027: a complete form has no problems', () => {
    expect(checkEventForm(good)).toEqual({});
  });
  it('GSN-2027: an empty form names every field', () => {
    expect(Object.keys(checkEventForm(emptyEventForm)).sort()).toEqual(['email', 'firstName', 'gender', 'lastName', 'phone', 'pillars']);
  });
  it('GSN-2027: a bad email, a number that isn\'t WhatsApp, and more than two areas are refused', () => {
    const p = checkEventForm({ ...good, email: 'aisha@', phone: '12345', pillars: ['faith', 'work', 'health'] });
    expect(p.email).toBe('Check your email address.');
    expect(p.phone).toMatch(/WhatsApp number/);
    expect(p.pillars).toBe('Choose up to two areas.');
  });
  it('GSN-2027: a number from another country is fine', () => {
    expect(checkEventForm({ ...good, phone: '+44 7700 900123' })).toEqual({});
  });
});

describe('GSN-2027: sending', () => {
  it('GSN-2027: sends tidy details to the Worker\'s event route', async () => {
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
    const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    await registerForEvent(good, send);
    expect(send).toHaveBeenCalledWith('https://registration.example.test/v1/events/register', expect.objectContaining({ method: 'POST' }));
    expect(JSON.parse(String(send.mock.calls[0]![1]!.body))).toEqual({
      event: 'gsn-2027', firstName: 'Aisha', lastName: 'Bello', email: 'aisha@example.test', phone: '+2348100000000',
      gender: 'sister', pillars: ['faith', 'work'], reminder: true, contact: false,
    });
  });
  it('GSN-2027: a rate limit is told apart from other failures', async () => {
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
    await expect(registerForEvent(good, async () => new Response(null, { status: 429 }))).rejects.toThrow('registration_rate_limited');
    await expect(registerForEvent(good, async () => new Response(null, { status: 503 }))).rejects.toThrow('registration_unavailable');
  });
});

describe('GSN-2027: countdown and calendar', () => {
  it('GSN-2027: counts down to 8pm WAT on 30 December, then stops', () => {
    expect(countdown(Date.parse('2026-12-29T18:59:30Z'))).toEqual({ days: 1, hours: 0, minutes: 0, seconds: 30 });
    expect(countdown(Date.parse('2026-12-30T19:00:00Z'))).toBeNull();
  });
  it('GSN-2027: the static .ics file is the one the code describes (8pm WAT is 19:00 UTC)', () => {
    const file = readFileSync('public/events/gsn-2027.ics', 'utf8');
    expect(file).toBe(gsnCalendarFile('https://wemovetomorrow.com'));
    expect(file).toContain('DTSTART:20261230T190000Z');
    expect(file).not.toMatch(/meet\.google\.com/);
  });
});

describe('GSN-2027: admin list', () => {
  it('GSN-2027: search finds a name, an email or a number written with spaces', () => {
    expect(searchRegistrations(rows, 'aisha b').map((r) => r.email)).toEqual(['aisha@example.test']);
    expect(searchRegistrations(rows, 'MUSA@').map((r) => r.email)).toEqual(['musa@example.test']);
    expect(searchRegistrations(rows, '7700 900').map((r) => r.email)).toEqual(['musa@example.test']);
    expect(searchRegistrations(rows, '  ')).toHaveLength(2);
  });
  it('GSN-2027: the CSV has a header row, one row each, and no cell a spreadsheet would run as a formula', () => {
    const csv = registrationsCsv(rows).trim().split('\r\n');
    expect(csv).toHaveLength(3);
    expect(csv[0]).toBe('"First name","Last name","Email","WhatsApp","Brother or sister","Areas","Event reminder","Contact about WMT","Source","Registered at"');
    expect(csv[1]).toContain('"Faith, Work"');
    expect(csv[2]).toContain('"\'=Sum"');
  });
});
