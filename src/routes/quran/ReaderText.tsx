import { Fragment, useEffect, useState, type CSSProperties } from 'react';
import type { MushafPage, ReaderSettings } from '../../lib/quranReader';
import { MushafLines } from './MushafLines';
import s from './Reader.module.css';

const fontLoads = new Map<number, Promise<FontFace>>();

function qpcFont(page: number) {
  let loading = fontLoads.get(page);
  if (!loading) {
    loading = new FontFace('WmtQpc' + page,
      'url(https://verses.quran.foundation/fonts/quran/hafs/v2/woff2/p' + page + '.woff2)').load()
      .then((font) => { document.fonts.add(font); return font; })
      .catch((error: unknown) => { fontLoads.delete(page); throw error; });
    fontLoads.set(page, loading);
  }
  return loading;
}

function decodeGlyph(code: string) {
  return code.replace(/&#(x[0-9a-f]+|\d+);/gi, (_, value: string) =>
    String.fromCodePoint(value.startsWith('x') ? parseInt(value.slice(1), 16) : Number(value)));
}

function translationText(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,sup').forEach((node) => node.remove());
  return doc.body.textContent ?? '';
}

export function ReaderText({ data, settings, playing, playingWord = null, preview = false, onAyah }: {
  data: MushafPage;
  settings: ReaderSettings;
  playing: string | null;
  /** The word being recited in the playing ayah (from the audio's segment timings). */
  playingWord?: number | null;
  preview?: boolean;
  /** G-16: open an ayah's sheet (translation, tafsir, revision bank, share). */
  onAyah?: (key: string) => void;
}) {
  const qpc = settings.mode === 'mushaf' && settings.script === 'qpc' && Boolean(data.lines?.length) &&
    typeof FontFace !== 'undefined' && !preview;
  const [font, setFont] = useState<number>();
  useEffect(() => {
    if (!qpc) return;
    let mounted = true;
    void qpcFont(data.page).then(() => { if (mounted) setFont(data.page); }, () => undefined);
    return () => { mounted = false; };
  }, [data.page, qpc]);

  const formattedPage = qpc && font === data.page;
  // Bug 5: the page keeps its 15 lines in Uthmani too, and while the page's glyph font loads.
  const textLines = settings.mode === 'mushaf' && !formattedPage && settings.script !== 'indopak' &&
    Boolean(data.lines?.length && data.lines.every((line) => line.every((word) => word.text)));
  const css = {
    // UI audit finding 10: the default (step 2) is 28px Arabic.
    '--reader-arabic-size': [1.45, 1.75, 2, 2.3, 2.6][settings.arabic_size - 1] + 'rem',
    '--reader-translation-size': [1, 1.0625, 1.1875, 1.3125, 1.5][settings.translation_size - 1] + 'rem',
    ...(formattedPage ? { '--reader-qpc-font': 'WmtQpc' + data.page } : {}),
  } as CSSProperties;

  const verses = data.verses.map((verse) => {
    const indoPak = settings.script === 'indopak' && verse.indoPak;
    return { ...verse, arabic: indoPak || verse.text, script: indoPak ? 'indopak' : 'uthmani' };
  });
  // A surah's banner and basmalah, as layout before its first ayah: the ayah text itself is unchanged.
  const surahStart = (key: string) => {
    const start = data.surahs?.find((item) => item.key === key);
    return start && <div className={s.surahStart} data-script={settings.script === 'indopak' ? 'indopak' : 'uthmani'}>
      <div className={s.printHeading} data-kind="surah">{start.name}</div>
      {start.bismillah && <div className={s.printHeading} data-kind="bismillah">{start.bismillah}</div>}
    </div>;
  };

  if (settings.mode === 'verse') return <ol className={s.verseList} style={css} aria-label={'Page ' + data.page + ' ayat'}>
    {verses.map((verse) => <li key={verse.key} className={s.verse}>
      {surahStart(verse.key)}
      {/* UI audit finding 39: the number sits at the start of the line in reading order (the right),
          plain 13px, no pill; the whole ayah opens its sheet. */}
      <div className={s.verseHead} dir="rtl">
        {onAyah
          ? <button type="button" className={s.ayahButton} aria-label={'Ayah ' + verse.key + ': translation and tafsir'}
              onClick={() => onAyah(verse.key)}>{verse.key}</button>
          : <span className={s.ayahNumber}>{verse.key}</span>}
      </div>
      <p className={s.ayah} data-script={verse.script} data-preview={preview || undefined} lang="ar" dir="rtl"
        translate="no" data-playing={playing === verse.key || undefined}
        onClick={onAyah ? () => onAyah(verse.key) : undefined}>{verse.arabic}</p>
      {settings.show_translation && verse.translation && <p className={s.translation}>{translationText(verse.translation)}</p>}
    </li>)}
  </ol>;

  return <div className={s.arabic} style={css} data-preview={preview || undefined} lang="ar" dir="rtl" translate="no"
    onClick={onAyah ? (event) => {
      const key = (event.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key;
      if (key) onAyah(key);
    } : undefined}>
    {formattedPage || textLines ? <>
      <div className={s.assistive}>{verses.map((verse) => verse.text).join(' ')}</div>
      <MushafLines data={data} text={!formattedPage} fitKey={settings.arabic_size + ':' + settings.script} renderLine={(line, index) => <div className={s.line} aria-hidden="true" data-line={index + 1}>
        {line.map((word, position) => <span key={position} data-key={word.key}
          data-playing={playing === word.key || undefined}
          data-word-active={(playing === word.key && playingWord !== null && word.n === playingWord) || undefined}>
          {formattedPage ? decodeGlyph(word.glyph) : word.text}</span>)}
      </div>} />
    </> : verses.map((verse) => <Fragment key={verse.key}>
      {surahStart(verse.key)}
      <span data-script={verse.script} data-key={verse.key}
        data-playing={playing === verse.key || undefined}>{verse.arabic}{' '}</span>
    </Fragment>)}
  </div>;
}
