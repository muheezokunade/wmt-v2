import { supabase } from './supabase';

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
  const { error } = await supabase().rpc('register_website_season', {
    p_season: input.season,
    p_name: input.name,
    p_email: input.email,
    p_whatsapp: input.phone,
    p_focus: input.focus,
  });
  if (error) throw error;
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
