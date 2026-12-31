import { Fragment, useEffect, useState, type CSSProperties } from 'react';
import { forAmiri, useQuranText } from '../../lib/quranFont';
import type { MushafPage, ReaderSettings } from '../../lib/quranReader';
import { surahName } from '../../lib/surahNames';
import { MushafLines } from './MushafLines';
import './quranFont.css';
import s from './Reader.module.css';
import { qpcFont } from './qpcFont';

function decodeGlyph(code: string) {
  return code.replace(/&#(x[0-9a-f]+|\d+);/gi, (_, value: string) =>
    String.fromCodePoint(value.startsWith('x') ? parseInt(value.slice(1), 16) : Number(value)));
}

function translationText(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,sup').forEach((node) => node.remove());
  return doc.body.textContent ?? '';
}

const INDOPAK = "1em 'Quran Foundation IndoPak'";
const canLoadFonts = () => typeof document.fonts?.load === 'function' && typeof document.fonts.check === 'function';

const AYAH_NUMBER = /^[\u0660-\u0669\u06F0-\u06F9]+$/;

export function ReaderText({ data, settings, playing, playingWord = null, preview = false, onAyah, onBackground }: {
  data: MushafPage;
  settings: ReaderSettings;
  playing: string | null;
  /** The word being recited in the playing ayah (from the audio's segment timings). */
  playingWord?: number | null;
  preview?: boolean;
  /** G-16: open an ayah's sheet (translation, tafsir, revision bank, share). */
  onAyah?: (key: string) => void;
  /** G-15c: a tap on the page that isn't an ayah's number shows or hides the reading controls. */
  onBackground?: () => void;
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

  // IndoPak has signs no other font here can draw, so it shows only in its own font. Until that's in, the Uthmani text.
  const wantsIndoPak = settings.script === 'indopak' && !preview;
  const [indoPakIn, setIndoPakIn] = useState(() => !canLoadFonts() || document.fonts.check(INDOPAK));
  useEffect(() => {
    if (!wantsIndoPak || indoPakIn) return;
    let mounted = true;
    void document.fonts.load(INDOPAK).then((faces) => { if (mounted && faces.length) setIndoPakIn(true); }, () => undefined);
    return () => { mounted = false; };
  }, [wantsIndoPak, indoPakIn]);

  // A preview is always drawn by Amiri.
  const drawnNow = useQuranText();
  const drawn = preview ? forAmiri : drawnNow;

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
    const indoPak = settings.script === 'indopak' && (preview || indoPakIn) && verse.indoPak;
    return { ...verse, arabic: indoPak || drawn(verse.text), script: indoPak ? 'indopak' : 'uthmani' };
  });
  // A surah's banner and basmalah, as layout before its first ayah: the ayah text itself is unchanged.
  const surahStart = (key: string) => {
    const start = data.surahs?.find((item) => item.key === key);
    return start && <div className={s.surahStart} data-script={settings.script === 'indopak' ? 'indopak' : 'uthmani'}>
      <div className={s.printHeading} data-kind="surah">{start.name}</div>
      {start.bismillah && <div className={s.printHeading} data-kind="bismillah">{start.bismillah}</div>}
    </div>;
  };

  // G-15c: Translation only, the translation as continuous prose, with the ayah numbers small.
  if (settings.mode === 'translation') return <div className={s.prose} style={css} aria-label={'Page ' + data.page + ' translation'}
    onClick={(event) => {
      const key = (event.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key;
      if (key && onAyah) onAyah(key); else onBackground?.();
    }}>
    {verses.some((verse) => verse.translation) ? verses.filter((verse) => verse.translation).map((verse) => <Fragment key={verse.key}>
      {data.surahs?.some((start) => start.key === verse.key) && <h3 className={s.proseSurah}>{surahName(verse.key)}</h3>}
      <span className={s.proseAyah} data-key={verse.key} data-playing={playing === verse.key || undefined}>
        <sup className={s.proseNumber}>{verse.key.split(':')[1]}</sup>{translationText(verse.translation ?? '')}{' '}
      </span>
    </Fragment>) : <p role="status">There’s no translation to show. Choose a translation language in Reading settings.</p>}
  </div>;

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
    onClick={(event) => {
      const word = (event.target as HTMLElement).closest<HTMLElement>('[data-key]');
      // G-15c: on the printed page only the ayah-number marker opens the study sheet; any other tap
      // shows or hides the controls. In running text, the ayah itself opens it.
      const printed = Boolean(word?.closest('[data-line]'));
      if (word?.dataset.key && onAyah && (!printed || word.dataset.ayahEnd !== undefined)) onAyah(word.dataset.key);
      else onBackground?.();
    }}>
    {formattedPage || textLines ? <>
      <div className={s.assistive}>{verses.map((verse) => verse.text).join(' ')}</div>
      <MushafLines data={data} text={!formattedPage} fitKey={settings.arabic_size + ':' + settings.script} renderLine={(line, index) => <div className={s.line} aria-hidden="true" data-line={index + 1}>
        {line.map((word, position) => <span key={position} data-key={word.key}
          data-ayah-end={(word.text !== undefined && AYAH_NUMBER.test(word.text)) || undefined}
          data-playing={playing === word.key || undefined}
          data-word-active={(playing === word.key && playingWord !== null && word.n === playingWord) || undefined}>
          {formattedPage ? decodeGlyph(word.glyph) : word.text && drawn(word.text)}</span>)}
      </div>} />
    </> : verses.map((verse) => <Fragment key={verse.key}>
      {surahStart(verse.key)}
      <span data-script={verse.script} data-key={verse.key}
        data-playing={playing === verse.key || undefined}>{verse.arabic}{' '}</span>
    </Fragment>)}
  </div>;
}
