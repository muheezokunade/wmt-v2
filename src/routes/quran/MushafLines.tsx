import { Fragment, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { MushafPage } from '../../lib/quranReader';
import s from './Reader.module.css';

/**
 * The printed page: each of the page's lines (with the surah banners and basmalah in their own slots)
 * on one line, never wrapped. Bug 5 (6 Dec): the type is scaled so the widest line fits the width,
 * at most the member's Arabic size, measured again when the width or the font changes.
 */
export function MushafLines({ data, renderLine, text = false, fitKey = '' }: {
  data: MushafPage;
  renderLine: (words: NonNullable<MushafPage['lines']>[number], index: number) => ReactNode;
  /** Words as text (Uthmani), not the page's own glyph font. */
  text?: boolean;
  /** Anything that changes the lines' natural width without changing the page's (the Arabic size): fit again. */
  fitKey?: string;
}) {
  const lines = data.lines ?? [];
  const page = useRef<HTMLDivElement>(null);
  const headingsAt = (index: number) => data.headings?.filter((heading) => heading.before === index).map((heading) =>
    <div key={heading.kind} className={s.printHeading} data-kind={heading.kind}>{heading.text}</div>);

  useLayoutEffect(() => {
    const el = page.current;
    if (!el) return;
    let width = -1;
    const fit = () => {
      const available = el.clientWidth;
      if (!available || available === width) return;
      width = available;
      el.style.setProperty('--fit', '1');
      const rows = Array.from(el.querySelectorAll<HTMLElement>('[data-line]'));
      const lineWidths = () => rows.map((line) => {
        let natural = 0;
        for (const word of Array.from(line.children) as HTMLElement[]) natural += word.getBoundingClientRect().width;
        const gap = parseFloat(getComputedStyle(line).columnGap) || 0;
        return natural + gap * Math.max(0, line.children.length - 1);
      });
      const naturals = lineWidths();
      let widest = Math.max(0, ...naturals);
      // A short line (the end of a surah) is centred, not stretched across the page.
      rows.forEach((line, i) => line.toggleAttribute('data-short', naturals[i]! < widest * 0.75));
      // Where the browser rounds letters to whole pixels, text doesn't shrink exactly in step with its
      // size, so measure the scaled lines too and take off the few pixels left.
      let scale = 1;
      for (let pass = 0; pass < 4 && widest > available; pass += 1) {
        scale = Math.floor(scale * (available / widest) * 1000) / 1000;
        el.style.setProperty('--fit', String(scale));
        widest = Math.max(0, ...lineWidths());
      }
    };
    fit();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => fit());
    observer?.observe(el);
    let live = true;
    // N-09: the page's own letters are a different height from the stand-in's. Show the page once they're
    // in and it has its final size; a slow font never holds it more than a second and a half.
    const show = () => el.removeAttribute('data-settling');
    if (document.fonts?.status === 'loading') el.setAttribute('data-settling', '');
    const limit = setTimeout(show, 1500);
    void document.fonts?.ready.then(() => { if (live) { width = -1; fit(); show(); } });
    return () => { live = false; clearTimeout(limit); observer?.disconnect(); };
  }, [data, text, fitKey]);

  return <div ref={page} className={s.printed} data-text={text || undefined}>
    {lines.map((words, index) => <Fragment key={index}>
      {headingsAt(index)}
      {renderLine(words, index)}
    </Fragment>)}
    {headingsAt(lines.length)}
  </div>;
}
