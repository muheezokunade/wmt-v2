import { useSyncExternalStore } from 'react';

/**
 * Our Qur'an source writes the open tanween with three marks made for the Mushaf's own font (U+0657, U+065E, U+0656). Amiri
 * Quran, which draws the text until that font arrives and whenever it can't, has no shape for one of them (an empty box) and
 * another meaning for the other two, but does have Unicode's own open tanween (U+08F0, U+08F1, U+08F2), which the Mushaf's font
 * hasn't. So Amiri gets the same marks under their standard names, and the Mushaf's font the text as it came. No letter and no
 * word changes, and it's for drawing only: never for what is kept, copied or shared as words.
 */
const TANWEEN: Record<string, string> = { '\u0657': '\u08f0', '\u065e': '\u08f1', '\u0656': '\u08f2' };
export const forAmiri = (arabic: string) => arabic.replace(/[\u0656\u0657\u065e]/g, (mark) => TANWEEN[mark]!);

const HAFS = 'Quran Foundation Hafs';
const HAFS_URL = 'https://verses.quran.foundation/fonts/quran/hafs/uthmanic_hafs/UthmanicHafs1Ver18.woff2';

function hafsFaces(): FontFace[] {
  const faces: FontFace[] = [];
  // Some browsers give a family's name with its quotes.
  document.fonts?.forEach?.((face) => { if (face.family.replace(/["']/g, '') === HAFS) faces.push(face); });
  return faces;
}

/** Whether the Mushaf's font is in, and so draws the Qur'an's text. Where a browser can't say, the text stays as it came. */
export const hafsIn = () => typeof document.fonts?.forEach !== 'function' || hafsFaces().some((face) => face.status === 'loaded');

/** The Qur'an's text for whichever font draws it now (a canvas; on a page, `useQuranText`). */
export const quranText = (arabic: string) => (hafsIn() ? arabic : forAmiri(arabic));

const watching = new Set<() => void>();
const tell = () => { for (const changed of watching) changed(); };

function watch(changed: () => void) {
  watching.add(changed);
  // `loaded` settles for each font by itself. The page's own "loadingdone" waits for every font being fetched, but comes again
  // when a new stylesheet has made the browser count a font it had as new for an instant.
  for (const face of hafsFaces()) if (face.status !== 'loaded') face.loaded.then(tell, () => undefined);
  const { fonts } = document;
  fonts?.addEventListener?.('loadingdone', changed);
  return () => { watching.delete(changed); fonts?.removeEventListener?.('loadingdone', changed); };
}

/** `quranText` on a page: drawn again when the Mushaf's font arrives. */
export function useQuranText(): (arabic: string) => string {
  return useSyncExternalStore(watch, hafsIn, () => true) ? same : forAmiri;
}
const same = (arabic: string) => arabic;

/** The Mushaf's font for a canvas, wherever a card is made. */
let hafs: Promise<unknown> | undefined;
export function loadHafs() {
  if (typeof FontFace === 'undefined') return Promise.resolve();
  hafs ??= new FontFace(HAFS, `url(${HAFS_URL}) format('woff2')`).load()
    .then((font) => { document.fonts.add(font); tell(); }, () => { hafs = undefined; });
  return hafs;
}
