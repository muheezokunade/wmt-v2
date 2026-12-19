import { useQuery } from '@tanstack/react-query';
import { joinGroupLink, normalizeWhatsapp } from './seasonJoin';
import { supabase } from './supabase';

/**
 * GSN-2027 (#27, Reviewer 19 Dec): the 2027 Goal-Setting Night. The public page at /2027 registers through the
 * registration Worker (rate-limited, like the season sign-up); owners and admins read the list in Admin › Events.
 * No emails or messages are sent from here.
 */
export const GSN = {
  key: 'gsn-2027',
  title: 'WMT 2027 Goal-Setting Night',
  // Wednesday 30 December 2026, 8:00pm WAT (UTC+1), about two hours.
  startsAt: '2026-12-30T19:00:00Z',
  endsAt: '2026-12-30T21:00:00Z',
  // The "WMT 2027 | Starting Together" group, from the Reviewer's note (#27, 19 Dec 22:45).
  group: 'https://chat.whatsapp.com/GOa5HllIyD5BNxTe30kqNe',
} as const;

export const PILLARS = [
  { id: 'faith', label: 'Faith', line: 'Prayer, Qur’an and character' },
  { id: 'health', label: 'Health', line: 'Sleep, food and movement' },
  { id: 'learning', label: 'Learning', line: 'Reading, courses and skills' },
  { id: 'work', label: 'Work', line: 'Career, business and money' },
] as const;
export type Pillar = typeof PILLARS[number]['id'];

export type EventForm = {
  firstName: string; lastName: string; email: string; phone: string; gender: '' | 'brother' | 'sister';
  pillars: Pillar[]; reminder: boolean; contact: boolean;
};
export const emptyEventForm: EventForm = {
  firstName: '', lastName: '', email: '', phone: '', gender: '', pillars: [], reminder: false, contact: false,
};
export type EventField = 'firstName' | 'lastName' | 'email' | 'phone' | 'gender' | 'pillars';
export const EVENT_FIELDS: EventField[] = ['firstName', 'lastName', 'email', 'phone', 'gender', 'pillars'];

/** What's wrong with each field, in the words shown under it. An empty object means it can be sent. */
export function checkEventForm(form: EventForm): Partial<Record<EventField, string>> {
  const problems: Partial<Record<EventField, string>> = {};
  if (!form.firstName.trim()) problems.firstName = 'Add your first name.';
  if (!form.lastName.trim()) problems.lastName = 'Add your last name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) problems.email = 'Check your email address.';
  if (!normalizeWhatsapp(form.phone)) problems.phone = 'Add a WhatsApp number, like 0810 000 0000, or +44 7700 900123.';
  if (!form.gender) problems.gender = 'Choose brother or sister.';
  if (form.pillars.length === 0) problems.pillars = 'Choose at least one area.';
  if (form.pillars.length > 2) problems.pillars = 'Choose up to two areas.';
  return problems;
}

export async function registerForEvent(form: EventForm, send: typeof fetch = fetch) {
  const endpoint = import.meta.env.VITE_WEBSITE_REGISTRATION_URL;
  if (!endpoint) throw new Error('registration_unavailable');
  const response = await send(endpoint + '/v1/events/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      event: GSN.key,
      firstName: form.firstName.trim().replace(/\s+/g, ' '),
      lastName: form.lastName.trim().replace(/\s+/g, ' '),
      email: form.email.trim().toLowerCase(),
      phone: normalizeWhatsapp(form.phone),
      gender: form.gender,
      pillars: form.pillars,
      reminder: form.reminder,
      contact: form.contact,
    }),
  });
  if (!response.ok) {
    throw new Error(response.status === 429 ? 'registration_rate_limited' : 'registration_unavailable');
  }
}

/** The WhatsApp group: the build's configured link where it has one, otherwise the one from the Reviewer's note. */
export const gsnGroupLink = () => joinGroupLink(import.meta.env.VITE_WMT_2027_WHATSAPP_GROUP) ?? GSN.group;

/** Days, hours, minutes and seconds until the start; null once it has started. */
export function countdown(now: number, startsAt = GSN.startsAt) {
  const left = Date.parse(startsAt) - now;
  if (left <= 0) return null;
  const s = Math.floor(left / 1000);
  return { days: Math.floor(s / 86_400), hours: Math.floor((s % 86_400) / 3_600), minutes: Math.floor((s % 3_600) / 60), seconds: s % 60 };
}

const icsTime = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d+/, '');
/** An .ics file for "Add to calendar". The meeting link goes to registrants separately, so it isn't in here. */
export function gsnCalendarFile(origin = window.location.origin) {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//We Move Tomorrow//Goal-Setting Night//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:gsn-2027@wemovetomorrow.com',
    'DTSTAMP:20261219T000000Z',
    `DTSTART:${icsTime(GSN.startsAt)}`,
    `DTEND:${icsTime(GSN.endsAt)}`,
    `SUMMARY:${GSN.title}`,
    'DESCRIPTION:Set your 2027 goals across Faith\\, Health\\, Learning and Work\\, with a plan you can start on 1 January.'
      + ' The Google Meet link comes to registrants before the night.',
    'LOCATION:Online (Google Meet)',
    `URL:${origin}/2027`,
    'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', `DESCRIPTION:${GSN.title} in one hour`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}

// Admin › Events.
export type EventRegistration = {
  first_name: string; last_name: string; email: string; whatsapp: string; gender: 'brother' | 'sister';
  pillars: Pillar[]; reminder_ok: boolean; contact_ok: boolean; source: 'web' | 'import'; created_at: string;
};
export type AdminEvent = { event: string; count: number; registrations: EventRegistration[] };
export const adminEventKey = (event: string) => ['admin-event', event] as const;

export function useAdminEvent(event: string, enabled: boolean) {
  return useQuery({
    queryKey: adminEventKey(event),
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase().rpc('admin_event_registrations', { p_event: event });
      if (error) throw new Error(error.message);
      return data as AdminEvent;
    },
  });
}

const pillarLabel = (id: string) => PILLARS.find((p) => p.id === id)?.label ?? id;
export const pillarsLabel = (ids: string[]) => ids.map(pillarLabel).join(', ');

/** Name, email or WhatsApp number containing the search, ignoring case and spaces in numbers. */
export function searchRegistrations(rows: EventRegistration[], query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  const digits = q.replace(/[\s()-]/g, '');
  return rows.filter((r) => `${r.first_name} ${r.last_name}`.toLowerCase().includes(q) || r.email.includes(q)
    || (digits.length >= 3 && r.whatsapp.includes(digits)));
}

function csvCell(value: string) {
  const safe = /^\s*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function registrationsCsv(rows: EventRegistration[]) {
  const head = ['First name', 'Last name', 'Email', 'WhatsApp', 'Brother or sister', 'Areas', 'Event reminder',
    'Contact about WMT', 'Source', 'Registered at'];
  const body = rows.map((r) => [r.first_name, r.last_name, r.email, r.whatsapp, r.gender, pillarsLabel(r.pillars),
    r.reminder_ok ? 'yes' : 'no', r.contact_ok ? 'yes' : 'no', r.source, r.created_at]);
  return [head, ...body].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
