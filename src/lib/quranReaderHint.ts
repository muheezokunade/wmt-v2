import type { QuranLanguage } from './quranAyah';
import type { ReaderSettings } from './quranReader';

/**
 * G-15d speed (#27, 17 Dec): what the reader showed last on this device, so a reopen can ask for the
 * page (its text, its recitation and its Mushaf font) while the member's Qur'an settings are still
 * loading from Supabase. Only public content is asked for with it; a wrong guess costs one request.
 * Holds no member data beyond a page number and display choices.
 */
export type ReaderHint = {
  page: number;
  language: QuranLanguage;
  reciter: number | null;
  script: ReaderSettings['script'];
  mode: ReaderSettings['mode'];
};

const KEY = 'wmt-reader-hint';
const languages = new Set(['en', 'yo', 'ha', 'ar']);
const scripts = new Set(['qpc', 'uthmani', 'indopak']);
const modes = new Set(['mushaf', 'verse', 'translation']);

export function readerHint(): ReaderHint | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Partial<ReaderHint> | null;
    if (!value || !Number.isInteger(value.page) || value.page! < 1 || value.page! > 604) return null;
    if (!languages.has(value.language as string) || !scripts.has(value.script as string) || !modes.has(value.mode as string)) return null;
    const reciter = Number.isInteger(value.reciter) && value.reciter! > 0 ? value.reciter! : null;
    return { page: value.page!, language: value.language!, reciter, script: value.script!, mode: value.mode! };
  } catch { return null; }
}

export function saveReaderHint(hint: ReaderHint) {
  try { window.localStorage.setItem(KEY, JSON.stringify(hint)); } catch { /* private window: this visit only */ }
}

/** The page the reader will most likely open: the one in the address, else the last one shown here. */
export function hintedPage(search: string, hint: ReaderHint | null) {
  const asked = Number(new URLSearchParams(search).get('page'));
  if (Number.isInteger(asked) && asked >= 1 && asked <= 604) return asked;
  return hint?.page ?? null;
}
