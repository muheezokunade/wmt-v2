import { useQuery } from '@tanstack/react-query';
import { accessToken, freshAccessToken } from './auth';
import { supabase } from './supabase';
import { timeLimit } from './timeLimit';

/**
 * Files in the private R2 bucket, through the files Worker (F-07, 01 Engineering Design 9).
 * The Worker acts with the member's own sign-in, so RLS on public.files decides who may
 * upload and who may play.
 */

export type FileKind = 'reflection_note' | 'buddy_note' | 'post_voice_note' | 'community_voice_note' | 'post_image' | 'donation_proof' | 'journal_note' | 'pause_photo';

export type StoredFile = {
  id: string;
  kind: FileKind;
  mime: string;
  size_bytes: number;
  duration_seconds: number | null;
  created_at: string;
};

export type FileFailure = 'not_signed_in' | 'not_allowed' | 'too_large' | 'invalid_file' | 'paused' | 'network' | 'unavailable' | 'server';

export class FileError extends Error {
  readonly reason: FileFailure;
  constructor(reason: FileFailure) {
    super(reason);
    this.reason = reason;
    this.name = 'FileError';
  }
}

const filesUrl = import.meta.env.VITE_FILES_URL;
export const isFilesConfigured = Boolean(filesUrl);

/**
 * How long to wait. A minute, or as long as the file needs on a slow line (8 KB a second): a 10-minute note is about
 * 1.8 MB, and at a flat minute it could never be sent on less than 240 kbps, however often they tried.
 */
export const waitFor = (bytes = 0): number => Math.max(60_000, Math.ceil(bytes / 8_192) * 1000);

async function call(path: string, init: RequestInit): Promise<Response> {
  if (!filesUrl) throw new FileError('unavailable');
  const token = await accessToken();
  if (!token) throw new FileError('not_signed_in');
  // Bug 4: never wait forever (the screen would sit on "Sending…" with no error).
  const send = (bearer: string) => fetch(`${filesUrl}${path}`, {
    ...init,
    headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${bearer}` },
    signal: timeLimit(waitFor(init.body instanceof Blob ? init.body.size : 0)),
  });
  let response: Response;
  try {
    response = await send(token);
    // A stored sign-in can be refused (it expired while the phone slept): refresh once and retry.
    if (response.status === 401) {
      const fresh = await freshAccessToken();
      if (fresh && fresh !== token) response = await send(fresh);
    }
  } catch {
    throw new FileError('network');
  }
  if (response.ok) return response;
  if (response.status === 401) throw new FileError('not_signed_in');
  if (response.status === 403 || response.status === 404) throw new FileError('not_allowed');
  if (response.status === 413) throw new FileError('too_large');
  if (response.status === 400 || response.status === 415) throw new FileError('invalid_file');
  // F-13: the team has paused uploads (public.feature_flags).
  if (response.status === 503 && ((await response.json().catch(() => ({}))) as { error?: string }).error === 'feature_paused') throw new FileError('paused');
  throw new FileError('server');
}

/** Uploads a recording (or a proof) into the member's Space. `visibility: 'space'`: only where the screen says everyone can hear it. */
export async function uploadFile(args: { spaceId: string; kind: FileKind; blob: Blob; seconds?: number; visibility?: 'space' }): Promise<StoredFile> {
  const params = new URLSearchParams({ space: args.spaceId, kind: args.kind });
  if (args.seconds !== undefined) params.set('seconds', String(Math.max(1, Math.round(args.seconds))));
  if (args.visibility) params.set('visibility', args.visibility);
  const response = await call(`/v1/files?${params.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': args.blob.type || 'application/octet-stream' },
    body: args.blob,
  });
  return (await response.json()) as StoredFile;
}

/** A link that plays the file for 10 minutes. Only people allowed to see the file get one. */
export async function fileLink(id: string): Promise<string> {
  const response = await call(`/v1/files/${encodeURIComponent(id)}/link`, { method: 'GET' });
  const { url } = (await response.json()) as { url: string };
  return url;
}

/** The same link for a screen: asked for again before it runs out. */
export function useFileLink(id: string | null) {
  return useQuery({ queryKey: ['file-link', id], enabled: Boolean(id), queryFn: () => fileLink(id as string), staleTime: 9 * 60_000, gcTime: 9 * 60_000, retry: false, refetchOnWindowFocus: false });
}

/** The file's bytes, through the files Worker (G-10: Download my data). */
export async function fileContent(id: string): Promise<Blob> {
  const response = await call(`/v1/files/${encodeURIComponent(id)}/content`, { method: 'GET' });
  return response.blob();
}

/** Fetch media as the viewer of this Community post. No persistent signed URL is returned. */
export async function communityMedia(postId: string, n = 0): Promise<Blob> {
  const photo = n > 0 ? `?n=${n}` : '';
  const response = await call(`/v1/community/${encodeURIComponent(postId)}/media${photo}`, { method: 'GET' });
  return response.blob();
}

/** The signed-in member's own files in a Space, newest first. */
export function useMyFiles(spaceId: string | null, userId: string | null) {
  return useQuery({
    queryKey: ['files', spaceId, userId],
    enabled: Boolean(spaceId && userId),
    queryFn: async () => {
      const { data, error } = await supabase()
        .from('files')
        .select('id, kind, mime, size_bytes, duration_seconds, created_at')
        .eq('space_id', spaceId as string)
        .eq('owner_id', userId as string)
        .order('created_at', { ascending: false })
        .limit(20);
      if (error) throw error;
      return (data ?? []) as StoredFile[];
    },
  });
}
