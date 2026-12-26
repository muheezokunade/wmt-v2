import { accessToken } from './auth';
import type { QuranProgress } from './quran';

export type MushafVerse = {
  key: string; text: string; indoPak?: string | null; translation?: string | null; audio: string | null;
  /** Word timings in the recitation: [word position, start ms, end ms]. */
  segments?: [number, number, number][] | null;
};
/** The word being recited at a time in its verse's audio, from the segment timings. */
export function wordAt(segments: MushafVerse['segments'], ms: number): number | null {
  const hit = segments?.find(([, start, end]) => ms >= start && ms < end);
  return hit ? hit[0] : null;
}
export type MushafPage = {
  page: number; juz: number; verses: MushafVerse[];
  lines?: { key: string; glyph: string; text?: string; n?: number }[][];
  headings?: { before: number; text: string; kind: 'surah' | 'bismillah' }[];
  /** Surahs that begin on this page: the banner and basmalah for the flowing text and verse mode. */
  surahs?: { key: string; name: string; bismillah: string | null }[];
};
export type Reciter = { id: number; name: string; style: string | null };
export type ReaderSettings = {
  /** G-15c: 'translation' is Translation only, the translation as continuous prose. */
  mode: 'mushaf' | 'verse' | 'translation';
  script: 'qpc' | 'uthmani' | 'indopak';
  arabic_size: number;
  translation_size: number;
  show_translation: boolean;
  reciter: number | null;
};
/** The reader's five Arabic text sizes (ReaderText), so other Qur'an screens follow the member's own choice. */
export const arabicRem = (size: number) => [1.45, 1.75, 2, 2.3, 2.6][size - 1] ?? 2;
export type ReaderProgress = {
  progress: QuranProgress;
  preferences?: ReaderSettings | null;
  action: string | null;
  actions: { id: string; title: string }[];
};

export const defaultReaderSettings: ReaderSettings = {
  mode: 'mushaf', script: 'qpc', arabic_size: 2, translation_size: 2, show_translation: true, reciter: null,
};
export const mushafPageAt = (start: number, offset: number) => 1 + (start - 1 + offset) % 604;

export class ReaderPageUnavailable extends Error {}

export async function readerContent<T>(path: string, signal: AbortSignal): Promise<T> {
  const endpoint = import.meta.env.VITE_QURAN_READER_URL as string | undefined;
  const token = endpoint && await accessToken();
  if (!endpoint || !token) throw new Error('reader_unavailable');
  const response = await fetch(endpoint + path, { headers: { Authorization: 'Bearer ' + token }, signal });
  if (response.status === 404 && response.headers.get('X-Reader-Error') === 'not_available:page') {
    throw new ReaderPageUnavailable();
  }
  if (!response.ok) throw new Error('reader_unavailable');
  return response.json() as Promise<T>;
}

/** G-15d: the Bismillah exactly as the reader API last sent it, kept for the opening screen. */
const BISMILLAH_KEY = 'wmt-reader-bismillah';
export function pageBismillah(page: MushafPage): string | null {
  return page.headings?.find((heading) => heading.kind === 'bismillah')?.text
    ?? page.surahs?.find((surah) => surah.bismillah)?.bismillah ?? null;
}
export function rememberBismillah(page: MushafPage) {
  const text = pageBismillah(page);
  if (!text) return;
  try { window.localStorage.setItem(BISMILLAH_KEY, text); } catch { /* private window: shown from the next page that has it */ }
}
export function lastBismillah(): string | null {
  try { return window.localStorage.getItem(BISMILLAH_KEY) || null; } catch { return null; }
}
