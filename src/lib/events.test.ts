// EVENTS (#27, Reviewer 20 Dec): the form checks, the Worker call, calendar links and Admin › Events helpers.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  calendarLink, checkEventDraft, checkEventForm, emptyEventDraft, emptyEventForm, eventWhen, feedbackCsv, fromLagos, googleCalendarLink,
  RECORDING_LINK, registerForEvent, registrationProblem, registrationsCsv, searchRegistrations, slugify, toLagos,
} from './events';
import { fetchUpcomingEvents } from './publicEvents';

const form = { ...emptyEventForm, firstName: '  Aisha  ', email: ' Aisha@Example.TEST ', phone: '0810 000 0000', reminder: true };

describe('EVENTS: registering', () => {
  it('EVENTS: names each missing field in words', () => {
    expect(checkEventForm(emptyEventForm)).toEqual({
      firstName: 'Add your first name.', phone: 'Add a WhatsApp number, like 0810 000 0000, or +44 7700 900123.', email: 'Check your email address.',
    });
    expect(checkEventForm(form)).toEqual({});
  });

  it('EVENTS: sends a tidy registration to the Worker and returns the links', async () => {
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
    const answer = { title: 'Goal-Setting Night', starts_at: 'a', ends_at: 'b', meet_link: 'https://meet.example.test/x', whatsapp_link: null, token: 't' };
    const send = vi.fn<typeof fetch>(async () => Response.json(answer));
    expect(await registerForEvent('goal-setting-night-2027', form, send)).toEqual(answer);
    expect(send).toHaveBeenCalledWith('https://registration.example.test/v1/events/register', expect.objectContaining({
      body: JSON.stringify({ event: 'goal-setting-night-2027', firstName: 'Aisha', email: 'aisha@example.test', phone: '+2348100000000', reminder: true, contact: false }),
    }));
    vi.unstubAllEnvs();
  });

  it('EVENTS: says plainly why registering failed', async () => {
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
    for (const [status, words] of [[409, 'Registration for this event has closed.'], [429, 'Too many tries from this connection. Wait a minute, then try again.'],
      [503, 'We couldn’t register you just now. Check your connection and try again.']] as const) {
      const send = vi.fn<typeof fetch>(async () => Response.json({}, { status }));
      expect(registrationProblem(await registerForEvent('k-k-k', form, send).catch((e: unknown) => e))).toBe(words);
    }
    vi.unstubAllEnvs();
  });

  it('EVENTS: calendar links carry the token and the Meet link', () => {
    expect(calendarLink('goal-setting-night-2027', 'abc', 'https://registration.example.test'))
      .toBe('https://registration.example.test/v1/events/calendar?key=goal-setting-night-2027&t=abc');
    const google = new URL(googleCalendarLink({ title: 'Goal-Setting Night', starts_at: '2026-12-30T19:30:00Z', ends_at: '2026-12-30T20:30:00Z', meet_link: 'https://meet.example.test/x', whatsapp_link: 'https://chat.whatsapp.com/ABCDEFGHIJ' }));
    expect(google.origin + google.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(google.searchParams.get('dates')).toBe('20261230T193000Z/20261230T203000Z');
    expect(google.searchParams.get('details')).toContain('https://chat.whatsapp.com/ABCDEFGHIJ');
    expect(google.searchParams.get('location')).toBe('https://meet.example.test/x');
  });

  it('EVENTS: times read in Lagos', () => {
    expect(eventWhen('2026-12-30T19:30:00Z')).toBe('Wednesday 30 December · 8:30pm WAT');
    expect(eventWhen('2027-02-06T19:00:00Z')).toBe('Saturday 6 February · 8pm WAT');
    expect(fromLagos('2026-12-30T20:30')).toBe('2026-12-30T19:30:00.000Z');
    expect(toLagos('2026-12-30T19:30:00Z')).toBe('2026-12-30T20:30');
  });

  it('EVENTS: the home page asks for upcoming events in one small request and copes with none', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://database.example.test');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_publishable_test');
    const send = vi.fn<typeof fetch>(async () => Response.json([{ key: 'goal-setting-night-2027', title: 'Goal-Setting Night' }, { nope: 1 }]));
    expect(await fetchUpcomingEvents(1, send)).toEqual([{ key: 'goal-setting-night-2027', title: 'Goal-Setting Night' }]);
    expect(send).toHaveBeenCalledWith('https://database.example.test/rest/v1/rpc/public_events', expect.objectContaining({ body: '{"p_limit":1}' }));
    expect(await fetchUpcomingEvents(1, vi.fn<typeof fetch>(async () => new Response(null, { status: 500 })))).toEqual([]);
    vi.unstubAllEnvs();
  });
});

describe('EVENTS: Admin › Events helpers', () => {
  const draft = { ...emptyEventDraft, key: 'pre-ramadan-2027', title: 'Pre-Ramadan webinar', startsAt: '2027-02-06T20:00', endsAt: '2027-02-06T21:00' };
  it('EVENTS: checks a new event before saving', () => {
    expect(checkEventDraft(draft, true)).toEqual({});
    expect(checkEventDraft({ ...draft, key: 'Bad Key', endsAt: '2027-02-06T19:00', meetLink: 'meet', whatsappLink: 'https://example.test/x' }, true)).toEqual({
      key: 'Use 4 to 60 lowercase letters, numbers and hyphens, like pre-ramadan-2027.', endsAt: 'It has to end after it starts.',
      meetLink: 'Paste the full link, starting https://', whatsappLink: 'Paste the group’s invite link, starting https://chat.whatsapp.com/',
    });
    expect(slugify('Pre-Ramadan Webinar 2027!')).toBe('pre-ramadan-webinar-2027');
  });

  it('EVENTS: searches and exports registrations safely', () => {
    const rows = [
      { first_name: 'Aisha', email: 'aisha@example.test', whatsapp: '+2348100000000', reminder_ok: true, contact_ok: false, source: 'web' as const, created_at: '2026-12-20T10:00:00Z' },
      { first_name: '=cmd', email: 'x@example.test', whatsapp: '+447700900123', reminder_ok: false, contact_ok: true, source: 'import' as const, created_at: '2026-12-01T10:00:00Z' },
    ];
    expect(searchRegistrations(rows, 'ais')).toHaveLength(1);
    expect(searchRegistrations(rows, '7700 900')).toHaveLength(1);
    const csv = registrationsCsv(rows);
    expect(csv.split('\r\n')[0]).toBe('"First name","Email","WhatsApp","Event reminders","Contact about WMT events","Source","Registered at"');
    expect(csv).toContain('"\'=cmd"');
  });
});

describe('EVENT-RECORDING', () => {
  const row = { first_name: '=SUM(A1)', email: 'aisha@example.test', was_there: true, rating: 4, takeaway: 'Say "yes",\nthen start', better: null, wmt: 'want' as const, created_at: 'a', updated_at: 'b' };
  it('the feedback CSV is quoted, and never a formula', () => {
    const [head, ...rest] = feedbackCsv([row, { ...row, was_there: false, rating: null, better: '@x', wmt: 'not_now' }]).split('\r\n');
    expect(head).toBe('"First name","Email","Was there","Rating out of 4","Takeaway","What would be better","WMT 2027","First sent at","Last sent at"');
    expect(rest[0]).toBe('"\'=SUM(A1)","aisha@example.test","yes","4","Say ""yes"",\nthen start","","Wants to join","a","b"');
    expect(rest[1]).toContain('"no","","Say ""yes"",\nthen start","\'@x","Not now"');
  });
  it('checks a recording link as the database does', () => {
    const database = /recording_url ~\s+'(\^https:[^']+\$)'/.exec(readFileSync('supabase/migrations/20270222997565_event_feedback.sql', 'utf8'))![1]!;
    for (const [link, ok] of [
      ['https://www.youtube.com/watch?v=AAAAAAAAAAA', true], ['https://m.youtube.com/watch?app=desktop&v=AAAAAAAAAAA', true], ['https://youtu.be/AAAAAAAAAAA?si=abc_DEF-1', true],
      ['https://www.youtube.com/live/AAAAAAAAAAA?feature=shared', true], ['http://youtu.be/AAAAAAAAAAA', false], ['https://youtube.com.example.test/watch?v=AAAAAAAAAAA', false],
      ['https://youtu.be/short', false], ['https://www.youtube.com/watch?list=x', false], ['https://youtu.be/AAAAAAAAAAA"x', false],
    ] as const) {
      expect([link, RECORDING_LINK.test(link)]).toEqual([link, ok]);
      expect([link, new RegExp(database).test(link)]).toEqual([link, ok]);
    }
  });
});
