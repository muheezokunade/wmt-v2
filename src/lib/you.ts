import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useAuth } from './auth';
import { initials } from './families';
import type { ZipEntry } from './zip';

/** You (G-10, 07 C18): the member's profile, settings, data download and account deletion. */

export type Profile = {
  id: string;
  first_name: string | null;
  gender: 'brother' | 'sister' | null;
  time_zone: string;
  /** A change waiting for the member's next day (D-12, DEC-19). */
  time_zone_next?: string | null;
  time_zone_from?: string | null;
  time_zone_changed_at?: string | null;
  family_visibility_at: string | null;
  /** Prayer times (G-17): city, country and Aladhan calculation method. */
  prayer_city?: string | null;
  prayer_country?: string | null;
  prayer_method?: number;
  /** 18 or over, confirmed (DEC-26). */
  adult_confirmed_at?: string | null;
  deletion_requested_at: string | null;
  created_at: string;
};

export const profileKey = (userId: string) => ['profile', userId] as const;

/** The signed-in member's initials for the header avatar on every tab (UI audit finding 27). */
export function useMyInitials(): string {
  const user = useAuth().user?.id ?? null;
  return initials(useProfile(user).data?.first_name ?? null);
}

export function useProfile(userId: string | null) {
  return useQuery({
    queryKey: profileKey(userId ?? 'none'),
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase()
        .from('profiles')
        .select('id, first_name, gender, time_zone, time_zone_next, time_zone_from, time_zone_changed_at, prayer_city, prayer_country, prayer_method, adult_confirmed_at, family_visibility_at, deletion_requested_at, created_at')
        .eq('id', userId as string)
        .single();
      if (error) throw error;
      return data as Profile;
    },
  });
}

/**
 * UNIQUE-NAMES (#27, 23 Dec): no two accounts have the same name. The database refuses a taken one with 'name_taken'
 * (unique_violation, 23505), and says nothing about who has it; nor does the app.
 */
export const NAME_TAKEN = 'That name is taken. Please choose another, for example by adding your surname.';
export function isNameTaken(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  return Boolean(e && (e.message ?? '').includes('name_taken'));
}

/** Members change only their first name here. Brother/Sister is set by an admin (DEC-33). */
export async function updateProfile(userId: string, patch: Pick<Profile, 'first_name'>): Promise<void> {
  const { error } = await supabase().from('profiles').update(patch).eq('id', userId);
  if (error) throw error;
}

/** DEC-19: a new time zone starts the next day, at most once in 30 days. Returns that day. */
export async function setMyTimeZone(timeZone: string): Promise<string | null> {
  const { data, error } = await supabase().rpc('set_my_time_zone', { p_time_zone: timeZone });
  if (error) throw new Error(error.message);
  return (data as string | null) ?? null;
}

/** A time zone as members know it: its city. "Africa/Lagos" reads "Lagos". */
export function zoneCity(zone: string): string {
  return (zone.split('/').pop() ?? zone).replace(/_/g, ' ');
}

/** All IANA zones the browser knows: Lagos first, then by city, the way they're shown. */
export function timeZones(): string[] {
  const all = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['Africa/Lagos', 'Europe/London', 'UTC'];
  return ['Africa/Lagos', ...all.filter((z) => z !== 'Africa/Lagos').sort((a, b) => zoneCity(a).localeCompare(zoneCity(b)))];
}

/**
 * G-17: where the member prays, for the times on Today's arc. SALAH-LOC: typing a city replaces her location (its row
 * is removed, so the city is used); saving only the method keeps the location.
 */
export async function savePrayerPlace(userId: string, city: string, country: string, method: number): Promise<void> {
  const { error } = await supabase()
    .from('profiles')
    .update({ prayer_city: city.trim() || null, prayer_country: country.trim() || null, prayer_method: method })
    .eq('id', userId);
  if (error) throw new Error(error.message);
  if (city.trim() && country.trim()) {
    const { error: cleared } = await supabase().rpc('clear_prayer_location');
    if (cleared) throw new Error(cleared.message);
  }
}

/** Only how the times are worked out: where she prays, her location included, stays as it is. */
export async function savePrayerMethod(userId: string, method: number): Promise<void> {
  const { error } = await supabase().from('profiles').update({ prayer_method: method }).eq('id', userId);
  if (error) throw new Error(error.message);
}

export async function requestAccountDeletion(): Promise<void> {
  const { error } = await supabase().rpc('request_account_deletion');
  if (error) throw error;
}

const README = `Your WMT data
=============

data.json holds everything WMT keeps about you, table by table: your profile, your groups,
goals and daily actions with every tick, each day's result, coins, XP, belts and certificates,
leave, pauses and pardons, family and community posts, journal, learning, Qur'an, money,
voice notes and proofs (as file details), and billing.
The files folder holds your voice notes and donation proofs themselves.

Saved card authorization codes are never included. Questions: wemovetomorrow.com/contact
`;

const EXTENSION: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/**
 * Builds the zip: data.json (export_my_data), README.txt, and the member's own files.
 * Calls back with progress so the screen can say what it's doing.
 */
export async function buildMyDataZip(onProgress?: (done: number, total: number) => void): Promise<{ blob: Blob; missing: number }> {
  const { data, error } = await supabase().rpc('export_my_data');
  if (error) throw error;
  const exported = data as Record<string, unknown> & { files?: Array<{ id: string; kind: string; mime: string; created_at: string }> };
  const files = exported.files ?? [];
  // The files code comes with the export, not with every opening of Today (Today's size, #27).
  const { fileContent, isFilesConfigured } = await import('./files');
  const encoder = new TextEncoder();
  const entries: ZipEntry[] = [
    { name: 'README.txt', data: encoder.encode(README) },
    { name: 'data.json', data: encoder.encode(JSON.stringify(exported, null, 2)) },
  ];
  let missing = 0;
  for (const [i, file] of files.entries()) {
    onProgress?.(i, files.length);
    if (!isFilesConfigured) {
      missing += 1;
      continue;
    }
    try {
      const blob = await fileContent(file.id);
      const ext = EXTENSION[file.mime] ?? 'bin';
      entries.push({ name: `files/${file.created_at.slice(0, 10)}-${file.kind}-${file.id.slice(0, 8)}.${ext}`, data: new Uint8Array(await blob.arrayBuffer()) });
    } catch {
      missing += 1;
    }
  }
  onProgress?.(files.length, files.length);
  const { makeZip } = await import('./zip');
  return { blob: new Blob([makeZip(entries)], { type: 'application/zip' }), missing };
}
