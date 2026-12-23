import { readFriendCode } from './friendCode';
import { joinRobotToken } from './auth/turnstile';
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
/**
 * The number as WhatsApp needs it. A Nigerian number may come as 0803…, +234 803…, 234803… or, very often,
 * +234 0803…: the 0 after the country code isn't part of the number, so it's taken out, never saved.
 */
export function normalizeWhatsapp(input: string) {
  const compact = input.trim().replace(/[ ()-]/g, '').replace(/^00(?=[1-9])/, '+');
  const nigerian = compact.match(/^(?:0|\+?2340?)([789][01][0-9]{8})$/);
  if (nigerian) return '+234' + nigerian[1];
  if (compact.startsWith('+234')) return null;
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
  // TURNSTILE-JOIN: nothing at all while the check is off.
  let turnstile: string | undefined;
  try {
    turnstile = await joinRobotToken('join');
  } catch {
    throw new Error('robot_check');
  }
  const response = await fetch(endpoint + '/v1/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // INVITE-1: the friend's code she arrived with, for admins to see who brought whom.
    body: JSON.stringify({ ...input, ...(readFriendCode() ? { friend: readFriendCode() } : {}), ...(turnstile ? { turnstile } : {}) }),
  });
  if (!response.ok) {
    // JOIN-SWITCH: sign-ups are closed until launch.
    const refused = response.status === 403 ? (await response.json().catch(() => null))?.error : undefined;
    if (refused === 'join_closed') throw new Error('registration_closed');
    if (refused === 'robot_check') throw new Error('robot_check');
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
