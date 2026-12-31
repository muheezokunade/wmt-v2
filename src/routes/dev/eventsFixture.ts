import type { AdminEventRow, EventFeedback, EventGoing, EventRegistrations, PublicEvent, Registered } from '../../lib/events';

/** EVENTS: made-up events for the /dev previews and tests. No real people. */
export const sampleEvent: PublicEvent = {
  key: 'goal-setting-night-2027',
  title: 'Goal-Setting Night',
  subline: 'Online · Free · One hour',
  description: 'One evening to plan your 2027, together.\n\nWe look back on 2026 honestly, set goals for Faith, Health, Learning and Work, and leave with the first week of daily actions ready to tick from 1 January.',
  starts_at: '2026-12-30T19:30:00Z',
  ends_at: '2026-12-30T20:30:00Z',
  hero_image: 'gsn-hero',
  scenes: [
    { title: 'Look back on 2026', text: 'An honest hour on what worked, what didn’t, and why.', image: 'gsn-reflect' },
    { title: 'Plan 2027 together', text: 'Set one goal for each area of life, with people setting theirs beside you.', image: 'gsn-together', chips: ['Faith', 'Health', 'Learning', 'Work'] },
    { title: 'Start on 1 January', text: 'Leave with your first week of daily actions, ready to tick.', image: 'gsn-dawn' },
  ],
  status: 'open',
  ended: false,
};

/** EVENTS-DESIGN: made-up initials and count for "N people are going". */
export const sampleGoing: EventGoing = { going: 48, initials: ['A', 'Y', 'F', 'K'] };

export const sampleRegistered: Registered = {
  title: sampleEvent.title, starts_at: sampleEvent.starts_at, ends_at: sampleEvent.ends_at,
  meet_link: 'https://meet.example.test/sample', whatsapp_link: 'https://chat.whatsapp.com/SAMPLEGROUP123',
  token: '00000000-0000-4000-8000-000000000001',
};

export const sampleAdminEvents: AdminEventRow[] = [
  { ...sampleEvent, published: true, meet_link: sampleRegistered.meet_link, whatsapp_link: sampleRegistered.whatsapp_link, recording_url: 'https://youtu.be/AAAAAAAAAAA', count: 3 },
  {
    key: 'pre-ramadan-2027', title: 'Pre-Ramadan webinar', subline: 'An hour to get ready for Ramadan.', description: '',
    starts_at: '2027-02-06T19:00:00Z', ends_at: '2027-02-06T20:00:00Z', hero_image: 'gsn-dawn', scenes: [],
    status: 'draft', ended: false, published: false, meet_link: null, whatsapp_link: null, recording_url: null, count: 0,
  },
];

export const sampleRegistrations: EventRegistrations = {
  event: sampleEvent.key,
  count: 3,
  registrations: [
    { first_name: 'Aisha', email: 'aisha@example.test', whatsapp: '+2348012345678', reminder_ok: true, contact_ok: true, source: 'web', created_at: '2026-12-20T10:00:00Z' },
    { first_name: 'Bilal', email: 'bilal@example.test', whatsapp: '+447700900123', reminder_ok: true, contact_ok: false, source: 'web', created_at: '2026-12-20T09:00:00Z' },
    { first_name: 'Zainab', email: 'zainab@example.test', whatsapp: '+2348098765432', reminder_ok: false, contact_ok: false, source: 'import', created_at: '2026-12-18T09:00:00Z' },
  ],
};

/** EVENT-RECORDING: made-up answers. */
export const sampleFeedback: EventFeedback = {
  event: sampleEvent.key, count: 3, not_there: 1, ratings: { 1: 0, 2: 0, 3: 1, 4: 1 }, wmt: { in: 1, want: 1, not_now: 1 },
  feedback: [
    { first_name: 'Aisha', email: 'aisha@example.test', was_there: true, rating: 4, takeaway: 'Start with one small action a day.', better: null, wmt: 'in', created_at: '2026-12-31T09:00:00Z', updated_at: '2026-12-31T09:00:00Z' },
    { first_name: 'Bilal', email: 'bilal@example.test', was_there: true, rating: 3, takeaway: 'Write the goal down.', better: 'More time for questions.', wmt: 'want', created_at: '2026-12-31T08:00:00Z', updated_at: '2026-12-31T08:30:00Z' },
    { first_name: 'Zainab', email: 'zainab@example.test', was_there: false, rating: null, takeaway: null, better: null, wmt: 'not_now', created_at: '2026-12-31T07:00:00Z', updated_at: '2026-12-31T07:00:00Z' },
  ],
};
export const noFeedback = (event: string): EventFeedback => ({
  event, count: 0, not_there: 0, ratings: { 1: 0, 2: 0, 3: 0, 4: 0 }, wmt: { in: 0, want: 0, not_now: 0 }, feedback: [],
});
