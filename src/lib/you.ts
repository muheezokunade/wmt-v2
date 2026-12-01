import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { fileContent, isFilesConfigured } from './files';
import { makeZip, type ZipEntry } from './zip';

/** You (G-10, 07 C18): the member's profile, settings, data download and account deletion. */

export type Profile = {
  id: string;
  first_name: string | null;
  gender: 'brother' | 'sister' | null;
  time_zone: string;
  family_visibility_at: string | null;
  deletion_requested_at: string | null;
  created_at: string;
};

export const profileKey = (userId: string) => ['profile', userId] as const;

export function useProfile(userId: string | null) {
  return useQuery({
    queryKey: profileKey(userId ?? 'none'),
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase()
        .from('profiles')
        .select('id, first_name, gender, time_zone, family_visibility_at, deletion_requested_at, created_at')
        .eq('id', userId as string)
        .single();
      if (error) throw error;
      return data as Profile;
    },
  });
}

export async function updateProfile(userId: string, patch: Partial<Pick<Profile, 'first_name' | 'gender'>>): Promise<void> {
  const { error } = await supabase().from('profiles').update(patch).eq('id', userId);
  if (error) throw error;
}

/** Family sharing (DEC-15): on = the Buddy Family sees my goals and days. */
export async function setFamilySharing(userId: string, on: boolean): Promise<void> {
  const { error } = await supabase()
    .from('profiles')
    .update({ family_visibility_at: on ? new Date().toISOString() : null })
    .eq('id', userId);
  if (error) throw error;
}

export async function requestAccountDeletion(): Promise<void> {
  const { error } = await supabase().rpc('request_account_deletion');
  if (error) throw error;
}

const README = `Your WMT data
=============

data.json holds everything WMT keeps about you, table by table: your profile, your Spaces,
goals and daily actions, Buddy Family, voice notes and proofs (as file details), and billing.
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
  return { blob: new Blob([makeZip(entries)], { type: 'application/zip' }), missing };
}
