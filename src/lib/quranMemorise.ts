import { pageForAyah, searchSurahs, surahNamed } from './quranIndex';

export type PracticeRange = { surah: number; first: number; last: number; firstPage: number; lastPage: number };

export function practiceRange(surah: number, first: number, last = first): PracticeRange | null {
  const start = pageForAyah(surah + ':' + first);
  const end = pageForAyah(surah + ':' + last);
  return start && end && first <= last
    ? { surah, first, last, firstPage: start.page, lastPage: end.page }
    : null;
}

export function practicePortion(portion: string): PracticeRange | null {
  const match = /^(?:(\d{1,3}):|(?:surah\s+)?(.+?)\s+)(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?$/i.exec(portion.trim());
  if (!match) return null;
  const [found, extra] = searchSurahs(match[2] ?? '');
  const surah = match[1] ? Number(match[1]) : surahNamed(match[2] ?? '') ?? (extra ? undefined : found?.surah);
  return surah ? practiceRange(surah, Number(match[3]), Number(match[4] ?? match[3])) : null;
}

export function memorisePath(base: string, range?: PracticeRange | null, page?: number, from?: "reader" | "revision") {
  const query = new URLSearchParams();
  if (range) query.set('portion', range.surah + ':' + range.first + (range.last > range.first ? '-' + range.last : ''));
  else if (page) query.set('page', String(page));
  if (from) query.set('from', from);
  return query.size ? base + '?' + query : base;
}
