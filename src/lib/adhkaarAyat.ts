import { useEffect, useState } from 'react';
import { pageForAyah } from './quranIndex';
import { readerContent, type MushafPage } from './quranReader';
import { readerHint } from './quranReaderHint';

/**
 * ADHKAAR: the ayat in the adhkaar (Ayat al-Kursi and the last three surahs, and two everyday du'as) come from our own Qur'an
 * source, as in the reader, and are kept on this phone so they open with no connection. Quran Foundation's terms let an app
 * keep its text for a week at most, so after 7 days without a connection they're gone until there is one.
 */
export type KeptAyah = { arabic: string; meaning: string | null; bismillah?: string; at: number };
export type KeptAyat = Record<string, KeptAyah>;

const KEY = 'wmt.adhkaar.ayat';
const DAY = 86_400_000;
export const KEEP_MS = 7 * DAY;

/** A translation's own markup and footnote numbers, as plain text. */
export function plain(html: string | null | undefined): string | null {
  if (!html) return null;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,sup').forEach((node) => node.remove());
  return doc.body.textContent?.trim() || null;
}

/**
 * Our Qur'an source writes the open tanween with three marks of its own font (U+0657, U+065E, U+0656). Amiri Quran, the font
 * in the app, has no shape for one of them and another meaning for the other two, but does have Unicode's own open tanween
 * (U+08F0, U+08F1, U+08F2). The same mark under its standard name: no letter and no word changes.
 */
const TANWEEN: Record<string, string> = { '\u0657': '\u08f0', '\u065e': '\u08f1', '\u0656': '\u08f2' };
export const forAmiri = (arabic: string) => arabic.replace(/[\u0656\u0657\u065e]/g, (mark) => TANWEEN[mark]!);

const MARK = /\{([^}]+)\}/;
/** The words of an ayah, without its number or the Mushaf's stop signs standing on their own. */
const words = (arabic: string) => arabic.split(/\s+/u).filter((word) => /\p{L}/u.test(word));

/**
 * The Arabic of a du'a that has an ayah inside, each marker ("43:13:12-20/20": words 12 to 20 of its 20) filled with those
 * words. Null if one isn't on this phone, or hasn't the number of words it had when the marker was made: never a text with a hole.
 */
export function filled(arabic: string, ayat: KeptAyat): string | null {
  const mark = MARK.exec(arabic);
  if (!mark) return arabic;
  const parts = mark[1]!.split(' ').map((part) => {
    const [, key = '', from, to, of] = /^(\d+:\d+):(\d+)-(\d+)\/(\d+)$/.exec(part) ?? [];
    const said = ayat[key] ? words(ayat[key].arabic) : [];
    return said.length > 0 && said.length === Number(of) ? said.slice(Number(from) - 1, Number(to)).join(' ') : null;
  });
  return parts.some((part) => part === null) ? null : arabic.replace(MARK, () => parts.join(' '));
}

/** The ayat this phone still may keep. A clock put back can't keep them longer either. */
export function keptAyat(now: number): KeptAyat {
  try {
    const kept = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as KeptAyat;
    return Object.fromEntries(Object.entries(kept).filter(([, ayah]) => ayah.arabic && now - ayah.at < KEEP_MS && now >= ayah.at - DAY));
  } catch { return {}; }
}

/** Asks for the pages these ayat are on, and keeps what came. A page that doesn't come leaves its ayat as they were. */
export async function loadAyat(keys: string[], load: typeof readerContent, signal: AbortSignal, now: number): Promise<KeptAyat> {
  const language = readerHint()?.language ?? 'en';
  const numbers = [...new Set(keys.map((key) => pageForAyah(key)!.page))];
  const pages = await Promise.allSettled(numbers.map((page) => load<MushafPage>(`/v1/mushaf/${page}?lang=${language}`, signal)));
  const wanted = new Set(keys);
  const ayat = keptAyat(now);
  for (const page of pages) {
    if (page.status === 'rejected') continue;
    for (const verse of page.value.verses) {
      if (!wanted.has(verse.key) || !verse.text) continue;
      const bismillah = page.value.surahs?.find((surah) => surah.key === verse.key)?.bismillah;
      ayat[verse.key] = { arabic: forAmiri(verse.text), meaning: plain(verse.translation), at: now, ...(bismillah ? { bismillah } : {}) };
    }
  }
  try { window.localStorage.setItem(KEY, JSON.stringify(ayat)); } catch { /* this visit only */ }
  return ayat;
}

/** What's kept, at once; and a fresh copy of what's missing or over a day old, whenever there's a connection. */
export function useAdhkaarAyat(keys: string[], load: typeof readerContent = readerContent) {
  const [ayat, setAyat] = useState<KeptAyat>(() => keptAyat(Date.now()));
  const [failed, setFailed] = useState(false);
  const asked = keys.join(' ');
  useEffect(() => {
    if (!asked) return undefined;
    const stop = new AbortController();
    const refresh = () => {
      const now = Date.now();
      const kept = keptAyat(now);
      const want = asked.split(' ').filter((key) => !kept[key] || now - kept[key].at > DAY);
      if (!want.length) return;
      setFailed(false);
      void loadAyat(want, load, stop.signal, now).then((got) => {
        if (stop.signal.aborted) return;
        setAyat(got);
        setFailed(want.some((key) => !got[key]));
      });
    };
    refresh();
    window.addEventListener('online', refresh);
    return () => { stop.abort(); window.removeEventListener('online', refresh); };
  }, [asked, load]);
  return { ayat, failed };
}
