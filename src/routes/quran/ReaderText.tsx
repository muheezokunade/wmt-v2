import { useEffect, useState, type CSSProperties } from 'react';
import type { MushafPage, ReaderSettings } from '../../lib/quranReader';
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

export function ReaderText({ data, settings, playing, preview = false }: {
  data: MushafPage;
  settings: ReaderSettings;
  playing: string | null;
  preview?: boolean;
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
  const css = {
    '--reader-arabic-size': [1.3, 1.55, 1.8, 2.1, 2.5][settings.arabic_size - 1] + 'rem',
    '--reader-translation-size': [1, 1.0625, 1.1875, 1.3125, 1.5][settings.translation_size - 1] + 'rem',
    ...(formattedPage ? { '--reader-qpc-font': 'WmtQpc' + data.page } : {}),
  } as CSSProperties;

  const verses = data.verses.map((verse) => {
    const indoPak = settings.script === 'indopak' && verse.indoPak;
    return { ...verse, arabic: indoPak || verse.text, script: indoPak ? 'indopak' : 'uthmani' };
  });
  if (settings.mode === 'verse') return <ol className={s.verseList} style={css} aria-label={'Page ' + data.page + ' ayat'}>
    {verses.map((verse) => <li key={verse.key} className={s.verse}>
      <span className={s.ayahNumber}>{verse.key}</span>
      <p className={s.ayah} data-script={verse.script} data-preview={preview || undefined} lang="ar" dir="rtl"
        translate="no" data-playing={playing === verse.key || undefined}>{verse.arabic}</p>
      {settings.show_translation && verse.translation && <p className={s.translation}>{translationText(verse.translation)}</p>}
    </li>)}
  </ol>;

  return <div className={s.arabic} style={css} data-preview={preview || undefined} lang="ar" dir="rtl" translate="no">
    {formattedPage ? <>
      <div className={s.assistive}>{verses.map((verse) => verse.text).join(' ')}</div>
      <div className={s.printed} aria-hidden="true">
        {data.lines?.map((line, index) => <div key={index} className={s.line}>
          {line.map((word, position) => <span key={position}
            data-playing={playing === word.key || undefined}>{decodeGlyph(word.glyph)}</span>)}
        </div>)}
      </div>
    </> : verses.map((verse) =>
      <span key={verse.key} data-script={verse.script}
        data-playing={playing === verse.key || undefined}>{verse.arabic}{' '}</span>)}
  </div>;
}
