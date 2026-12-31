import { useQuery } from '@tanstack/react-query';
import { normalizeWhatsapp } from './seasonJoin';
import { joinRobotToken } from './auth/turnstile';
import { isSupabaseConfigured, supabase } from './supabase';

/**
 * EVENTS (#27, Reviewer 20 Dec): one reusable events feature. Events are data (public.events); the public page is
 * /events/:key and registers through the rate-limited registration Worker, which answers with the Meet and WhatsApp
 * links and a calendar token. Owners and admins set events up in Admin › Events. No emails or messages are sent.
 */

/** chips (EVENTS-DESIGN): up to six short labels shown under a scene's line, like the four pillars. */
export type EventScene = { title: string; text: string; image: string; chips?: string[] };
export type PublicEvent = {
  key: string; title: string; subline: string; description: string; starts_at: string; ends_at: string;
  hero_image: string; scenes: EventScene[]; status: 'draft' | 'open' | 'closed' | 'past'; ended: boolean;
  /** EVENT-RECORDING: there's one to watch. Its link comes only after the feedback form. */
  has_recording?: boolean;
};
export type AdminEventRow = PublicEvent & { published: boolean; meet_link: string | null; whatsapp_link: string | null; recording_url?: string | null; count: number };
export type Registered = { title: string; starts_at: string; ends_at: string; meet_link: string | null; whatsapp_link: string | null; token: string };

/** The site's own photos an event can use (public/img/website/<name>-1x.webp and -2x.webp). */
export const EVENT_PHOTOS = [
  { name: 'gsn-hero', label: 'Goal-Setting Night' },
  { name: 'gsn-reflect', label: 'Looking back' },
  { name: 'gsn-together', label: 'Together' },
  { name: 'gsn-dawn', label: 'Dawn' },
  { name: 'hero', label: 'WMT 2027' },
  { name: 'day', label: 'Every day' },
  { name: 'family', label: 'Family' },
  { name: 'belt', label: 'Belts' },
  { name: 'wide', label: 'Wide' },
] as const;

export const eventsKey = ['events'] as const;

async function rpc<T>(name: string, args?: Record<string, unknown>) {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

/** One published event's page; null when there's no such published event. */
export function useEventPage(key: string | undefined) {
  return useQuery({
    queryKey: [...eventsKey, 'page', key],
    enabled: Boolean(key) && isSupabaseConfigured,
    queryFn: () => rpc<PublicEvent | null>('event_page', { p_key: key }),
  });
}

/** EVENTS-DESIGN: "N people are going" above the form: a count and the first letter of the latest four first names. */
export type EventGoing = { going: number; initials: string[] };
/** Below this many, the page doesn't show the count (a handful reads as empty, not as company). */
export const GOING_SHOWN_FROM = 10;
export function useEventGoing(key: string | undefined) {
  return useQuery({
    queryKey: [...eventsKey, 'going', key],
    enabled: Boolean(key) && isSupabaseConfigured,
    staleTime: 60_000,
    queryFn: () => rpc<EventGoing | null>('event_going', { p_key: key }),
  });
}

/** Upcoming events: published, open and not yet ended, soonest first. The home page uses the first. */
export function useUpcomingEvents(limit = 3) {
  return useQuery({
    queryKey: [...eventsKey, 'upcoming', limit],
    enabled: isSupabaseConfigured,
    staleTime: 60_000,
    queryFn: () => rpc<PublicEvent[]>('public_events', { p_limit: limit }),
  });
}

export type EventForm = { firstName: string; email: string; phone: string; reminder: boolean; contact: boolean };
export const emptyEventForm: EventForm = { firstName: '', email: '', phone: '', reminder: false, contact: false };
export type EventField = 'firstName' | 'email' | 'phone';
export const EVENT_FIELDS: EventField[] = ['firstName', 'phone', 'email'];

/** What's wrong with each field, in the words shown under it. An empty object means it can be sent. */
export function checkEventForm(form: EventForm): Partial<Record<EventField, string>> {
  const problems: Partial<Record<EventField, string>> = {};
  if (!form.firstName.trim()) problems.firstName = 'Add your first name.';
  if (!normalizeWhatsapp(form.phone)) problems.phone = 'Add a WhatsApp number, like 0810 000 0000, or +44 7700 900123.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) problems.email = 'Check your email address.';
  return problems;
}

export const registrationEndpoint = () => import.meta.env.VITE_WEBSITE_REGISTRATION_URL as string | undefined;

export class EventRegistrationError extends Error {}

export async function registerForEvent(key: string, form: EventForm, send: typeof fetch = fetch): Promise<Registered> {
  const endpoint = registrationEndpoint();
  if (!endpoint) throw new EventRegistrationError('registration_unavailable');
  // TURNSTILE-JOIN: nothing at all while the check is off.
  let turnstile: string | undefined;
  try {
    turnstile = await joinRobotToken('event');
  } catch {
    throw new EventRegistrationError('robot_check');
  }
  const response = await send(endpoint + '/v1/events/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      event: key,
      firstName: form.firstName.trim().replace(/\s+/g, ' '),
      email: form.email.trim().toLowerCase(),
      phone: normalizeWhatsapp(form.phone),
      reminder: form.reminder,
      contact: form.contact,
      ...(turnstile ? { turnstile } : {}),
    }),
  });
  if (!response.ok) {
    const refused = response.status === 403 ? (await response.json().catch(() => null) as { error?: unknown } | null)?.error : undefined;
    const word = response.status === 429 ? 'registration_rate_limited' : response.status === 409 ? 'event_closed'
      : response.status === 400 ? 'invalid_registration' : refused === 'robot_check' ? 'robot_check' : 'registration_unavailable';
    throw new EventRegistrationError(word);
  }
  return await response.json() as Registered;
}

export function registrationProblem(error: unknown) {
  const word = error instanceof Error ? error.message : '';
  if (word === 'registration_rate_limited') return 'Too many tries from this connection. Wait a minute, then try again.';
  if (word === 'event_closed') return 'Registration for this event has closed.';
  if (word === 'invalid_registration') return 'Check your details and try again.';
  if (word === 'robot_check') return 'We couldn’t check this browser just now. Try again in a moment.';
  return 'We couldn’t register you just now. Check your connection and try again.';
}

/** The calendar file for one registration: served by the Worker as text/calendar, with the links. */
/** EVENT-RECORDING (Muheez, 31 Dec): what someone says about the night before its recording opens. */
export type FeedbackForm = {
  there: '' | 'yes' | 'no'; rating: string; takeaway: string; better: string; wmt: '' | 'in' | 'want' | 'not_now'; firstName: string; email: string;
};
export const emptyFeedback: FeedbackForm = { there: '', rating: '', takeaway: '', better: '', wmt: '', firstName: '', email: '' };
export type FeedbackField = 'there' | 'rating' | 'wmt' | 'firstName' | 'email';
export const FEEDBACK_FIELDS: FeedbackField[] = ['there', 'rating', 'wmt', 'firstName', 'email'];

export function checkFeedback(form: FeedbackForm): Partial<Record<FeedbackField, string>> {
  const problems: Partial<Record<FeedbackField, string>> = {};
  if (!form.there) problems.there = 'Tell us if you were there.';
  if (form.there === 'yes' && !form.rating) problems.rating = 'Tell us how it was.';
  if (!form.wmt) problems.wmt = 'Choose one.';
  if (!form.firstName.trim()) problems.firstName = 'Add your first name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) problems.email = 'Check your email address.';
  return problems;
}

/** Saves the answers through the registration Worker, which then says where the recording is. */
export async function submitEventFeedback(key: string, form: FeedbackForm, send: typeof fetch = fetch): Promise<{ recording_url: string }> {
  const endpoint = registrationEndpoint();
  if (!endpoint) throw new EventRegistrationError('registration_unavailable');
  let turnstile: string | undefined;
  try {
    turnstile = await joinRobotToken('event');
  } catch {
    throw new EventRegistrationError('robot_check');
  }
  const there = form.there === 'yes';
  const response = await send(endpoint + '/v1/events/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      event: key,
      firstName: form.firstName.trim().replace(/\s+/g, ' '),
      email: form.email.trim().toLowerCase(),
      wasThere: there,
      rating: there ? Number(form.rating) : null,
      takeaway: there ? form.takeaway.trim() : '',
      better: there ? form.better.trim() : '',
      wmt: form.wmt,
      ...(turnstile ? { turnstile } : {}),
    }),
  });
  if (!response.ok) {
    const refused = response.status === 403 ? (await response.json().catch(() => null) as { error?: unknown } | null)?.error : undefined;
    throw new EventRegistrationError(response.status === 429 ? 'registration_rate_limited' : response.status === 400 ? 'invalid_registration'
      : response.status === 404 || response.status === 409 ? 'no_recording' : refused === 'robot_check' ? 'robot_check' : 'registration_unavailable');
  }
  return await response.json() as { recording_url: string };
}

export function feedbackProblem(error: unknown) {
  const word = error instanceof Error ? error.message : '';
  if (word === 'no_recording') return 'The recording isn’t up yet. Come back a little later.';
  if (word === 'registration_rate_limited' || word === 'invalid_registration' || word === 'robot_check') return registrationProblem(error);
  return 'We couldn’t send your answers just now. Check your connection and try again.';
}

/** The short summary of an event to read instead of watching, for the events that have one (Muheez, 31 Dec). */
const SUMMARIES: Record<string, string> = { 'goal-setting-night-2027': '/summaries/wmt-goal-setting-night-summary.pdf' };
export const eventSummary = (key: string): string | null => (Object.hasOwn(SUMMARIES, key) ? SUMMARIES[key] ?? null : null);

/** The player's address for a YouTube link, or null when it isn't one. */
export function recordingEmbed(link: string): string | null {
  try {
    const url = new URL(link);
    const host = url.hostname.replace(/^(?:www|m)\./, '');
    const id = host === 'youtu.be' ? url.pathname.slice(1)
      : host === 'youtube.com' ? url.searchParams.get('v') ?? /^\/(?:live|embed)\/([^/]+)/.exec(url.pathname)?.[1] : null;
    return url.protocol === 'https:' && id && /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1` : null;
  } catch {
    return null;
  }
}

/** Kept on this device only, so someone who has answered doesn't answer again to finish watching. */
export type KeptRecording = { url: string; name: string; wmt: FeedbackForm['wmt'] };
const recordingKey = (key: string) => 'wmt.recording.' + key;
export function rememberRecording(key: string, kept: KeptRecording) {
  try { localStorage.setItem(recordingKey(key), JSON.stringify(kept)); } catch { /* A private window: it asks again next time. */ }
}
export function rememberedRecording(key: string): KeptRecording | null {
  try {
    const kept = JSON.parse(localStorage.getItem(recordingKey(key)) ?? 'null') as KeptRecording | null;
    return kept && typeof kept.name === 'string' && recordingEmbed(kept.url) ? kept : null;
  } catch {
    return null;
  }
}

export function calendarLink(key: string, token: string, endpoint = registrationEndpoint()) {
  return endpoint ? `${endpoint}/v1/events/calendar?key=${encodeURIComponent(key)}&t=${encodeURIComponent(token)}` : null;
}

const googleTime = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** Add to Google Calendar, with the links in the details. */
export function googleCalendarLink(event: { title: string; subline?: string; starts_at: string; ends_at: string; meet_link: string | null; whatsapp_link: string | null }) {
  const details = [event.subline, event.meet_link && `Join online: ${event.meet_link}`, event.whatsapp_link && `WhatsApp group: ${event.whatsapp_link}`]
    .filter(Boolean).join('\n\n');
  const params = new URLSearchParams({
    action: 'TEMPLATE', text: event.title, dates: `${googleTime(event.starts_at)}/${googleTime(event.ends_at)}`, details,
    ...(event.meet_link ? { location: event.meet_link } : {}),
  });
  return 'https://calendar.google.com/calendar/render?' + params.toString();
}

export { eventWhen } from './eventWhen';

export const descriptionParagraphs = (text: string) => text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

// Admin › Events.
export type EventRegistration = {
  first_name: string; email: string; whatsapp: string; reminder_ok: boolean; contact_ok: boolean;
  source: 'web' | 'import'; created_at: string;
};
export type EventRegistrations = { event: string; count: number; registrations: EventRegistration[] };
export const adminEventsKey = ['admin-events'] as const;

export function useAdminEvents(enabled: boolean) {
  return useQuery({ queryKey: adminEventsKey, enabled, queryFn: () => rpc<AdminEventRow[]>('admin_events') });
}

export function useEventRegistrations(event: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: [...adminEventsKey, 'registrations', event],
    enabled: enabled && Boolean(event),
    queryFn: () => rpc<EventRegistrations>('admin_event_registrations', { p_event: event }),
  });
}

/** EVENT-RECORDING: what people said before watching. The counts are for admins; `feedback` is empty except for the owner. */
export type EventFeedbackRow = {
  first_name: string; email: string; was_there: boolean; rating: number | null; takeaway: string | null; better: string | null;
  wmt: 'in' | 'want' | 'not_now'; created_at: string; updated_at: string;
};
export type EventFeedback = {
  event: string; count: number; not_there: number; ratings: Record<'1' | '2' | '3' | '4', number>;
  wmt: Record<EventFeedbackRow['wmt'], number>; feedback: EventFeedbackRow[];
};
export const FEEDBACK_WMT: Record<EventFeedbackRow['wmt'], string> = { in: 'Already in WMT', want: 'Wants to join', not_now: 'Not now' };

export function useEventFeedback(event: string) {
  return useQuery({
    queryKey: [...adminEventsKey, 'feedback', event],
    queryFn: () => rpc<EventFeedback>('admin_event_feedback', { p_event: event }),
  });
}

export type EventDraft = {
  key: string; title: string; subline: string; description: string; startsAt: string; endsAt: string;
  meetLink: string; whatsappLink: string; recordingLink: string; heroImage: string; scenes: EventScene[];
};
export const emptyEventDraft: EventDraft = {
  key: '', title: '', subline: '', description: '', startsAt: '', endsAt: '', meetLink: '', whatsappLink: '', recordingLink: '', heroImage: 'hero', scenes: [],
};

/** A datetime-local value ("2026-12-30T20:30") read as Lagos time (WAT, UTC+1, no daylight saving). */
export const fromLagos = (local: string) => (local ? new Date(local + ':00+01:00').toISOString() : '');
export const toLagos = (iso: string) => (iso ? new Date(Date.parse(iso) + 3_600_000).toISOString().slice(0, 16) : '');

export const slugify = (title: string) => title.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '')
  .replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

/** EVENT-RECORDING: one YouTube video, as the database checks it (events_recording_url_ok). */
export const RECORDING_LINK = /^https:\/\/((www\.|m\.)?youtube\.com\/(watch\?([\w=%.-]+&)*v=[\w-]{11}(&[\w=%.&-]*)?|live\/[\w-]{11}(\?[\w=%.&-]*)?)|youtu\.be\/[\w-]{11}(\?[\w=%.&-]*)?)$/;

export type DraftField = 'key' | 'title' | 'startsAt' | 'endsAt' | 'meetLink' | 'whatsappLink' | 'recordingLink' | 'scenes';
export function checkEventDraft(draft: EventDraft, isNew: boolean): Partial<Record<DraftField, string>> {
  const problems: Partial<Record<DraftField, string>> = {};
  if (isNew && !/^[a-z0-9][a-z0-9-]{2,58}[a-z0-9]$/.test(draft.key)) problems.key = 'Use 4 to 60 lowercase letters, numbers and hyphens, like pre-ramadan-2027.';
  if (!draft.title.trim()) problems.title = 'Add a title.';
  if (!draft.startsAt) problems.startsAt = 'Choose when it starts.';
  if (!draft.endsAt) problems.endsAt = 'Choose when it ends.';
  else if (draft.startsAt && draft.endsAt <= draft.startsAt) problems.endsAt = 'It has to end after it starts.';
  if (draft.meetLink.trim() && !/^https:\/\/\S+$/.test(draft.meetLink.trim())) problems.meetLink = 'Paste the full link, starting https://';
  if (draft.whatsappLink.trim() && !/^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]{10,40}$/.test(draft.whatsappLink.trim())) {
    problems.whatsappLink = 'Paste the group’s invite link, starting https://chat.whatsapp.com/';
  }
  const recording = draft.recordingLink.trim();
  if (recording && (recording.length > 300 || !RECORDING_LINK.test(recording))) problems.recordingLink = 'Paste the video’s YouTube link, like https://youtu.be/…';
  if (draft.scenes.some((sc) => !sc.title.trim())) problems.scenes = 'Give each extra scene a title, or remove it.';
  return problems;
}

export const draftFromEvent = (e: AdminEventRow): EventDraft => ({
  key: e.key, title: e.title, subline: e.subline, description: e.description, startsAt: toLagos(e.starts_at), endsAt: toLagos(e.ends_at),
  meetLink: e.meet_link ?? '', whatsappLink: e.whatsapp_link ?? '', recordingLink: e.recording_url ?? '', heroImage: e.hero_image, scenes: e.scenes,
});

export const draftFields = (d: EventDraft) => ({
  title: d.title.trim(), subline: d.subline.trim(), description: d.description.trim(),
  starts_at: fromLagos(d.startsAt), ends_at: fromLagos(d.endsAt), meet_link: d.meetLink.trim(), whatsapp_link: d.whatsappLink.trim(),
  recording_url: d.recordingLink.trim(),
  hero_image: d.heroImage, scenes: d.scenes.map((sc) => ({
    title: sc.title.trim(), text: sc.text.trim(), image: sc.image, ...(sc.chips?.length ? { chips: sc.chips } : {}),
  })),
});

export const saveEvent = (key: string, draft: EventDraft) => rpc<AdminEventRow>('admin_save_event', { p_key: key, p_fields: draftFields(draft) });
export const setEvent = (key: string, change: { published?: boolean; status?: PublicEvent['status'] }) =>
  rpc<AdminEventRow>('admin_set_event', { p_key: key, p_published: change.published ?? null, p_status: change.status ?? null });

/** Name, email or WhatsApp number containing the search, ignoring case and spaces in numbers. */
export function searchRegistrations(rows: EventRegistration[], query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  const digits = q.replace(/[\s()-]/g, '');
  return rows.filter((r) => r.first_name.toLowerCase().includes(q) || r.email.includes(q)
    || (digits.length >= 3 && r.whatsapp.includes(digits)));
}

/** One cell of a CSV, quoted, and never a formula when a spreadsheet opens it. */
export function csvCell(value: string) {
  const safe = /^\s*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function registrationsCsv(rows: EventRegistration[]) {
  const head = ['First name', 'Email', 'WhatsApp', 'Event reminders', 'Contact about WMT events', 'Source', 'Registered at'];
  const body = rows.map((r) => [r.first_name, r.email, r.whatsapp, r.reminder_ok ? 'yes' : 'no', r.contact_ok ? 'yes' : 'no', r.source, r.created_at]);
  return [head, ...body].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
export function feedbackCsv(rows: EventFeedbackRow[]) {
  const head = ['First name', 'Email', 'Was there', 'Rating out of 4', 'Takeaway', 'What would be better', 'WMT 2027', 'First sent at', 'Last sent at'];
  const body = rows.map((r) => [r.first_name, r.email, r.was_there ? 'yes' : 'no', r.rating === null ? '' : String(r.rating), r.takeaway ?? '', r.better ?? '',
    FEEDBACK_WMT[r.wmt], r.created_at, r.updated_at]);
  return [head, ...body].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
