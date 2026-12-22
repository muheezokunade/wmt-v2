import { readFriendCode } from './friendCode';
export const focusOptions = [
  'Pray on time',
  'Qur’an',
  'Fitness',
  'Study',
  'Career',
  'Business',
  'Finances',
  'Family',
  'Sleep',
  'Character',
];
export function normalizeWhatsapp(input: string) {
  const compact = input.trim().replace(/[ ()-]/g, '');
  const local = compact.match(/^0([789][01][0-9]{8})$/);
  if (local) return '+234' + local[1];
  return /^\+[1-9][0-9]{7,14}$/.test(compact) ? compact : null;
}
export async function registerSeason(input: {
  season: string;
  name: string;
  email: string;
  phone: string;
  focus: string[];
}) {
  const endpoint = import.meta.env.VITE_WEBSITE_REGISTRATION_URL;
  if (!endpoint) throw new Error('registration_unavailable');
  const response = await fetch(endpoint + '/v1/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // INVITE-1: the friend's code she arrived with, for admins to see who brought whom.
    body: JSON.stringify({ ...input, ...(readFriendCode() ? { friend: readFriendCode() } : {}) }),
  });
  if (!response.ok) {
    // JOIN-SWITCH: sign-ups are closed until launch.
    if (response.status === 403 && (await response.json().catch(() => null))?.error === 'join_closed') throw new Error('registration_closed');
    throw new Error(response.status === 429 ? 'registration_rate_limited' : 'registration_unavailable');
  }
}
export function joinGroupLink(raw: unknown) {
  if (typeof raw !== 'string') return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' &&
      url.hostname === 'chat.whatsapp.com' &&
      /^\/[A-Za-z0-9]+$/.test(url.pathname) &&
      !url.username &&
      !url.password &&
      !url.port
      ? url.href
      : null;
  } catch {
    return null;
  }
}
