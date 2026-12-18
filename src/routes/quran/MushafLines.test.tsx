import { readFileSync } from 'node:fs';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { MushafPage } from '../../lib/quranReader';
import { MushafLines } from './MushafLines';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('scales the lines until they fit, even where letters round to whole pixels', () => {
  // Each 60px word rounds up to the next whole pixel when scaled, as hinted fonts do: one pass at
  // 300/480 leaves 8 words at 38px, which is 304px in a 300px page.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
  const fitOf = (el: Element) => Number(el.closest<HTMLElement>('[style*="--fit"]')?.style.getPropertyValue('--fit') || 1);
  const width = (el: Element) => Math.ceil(60 * fitOf(el));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { width: width(this) } as DOMRect;
  });
  const words = Array.from({ length: 8 }, (_, n) => ({ key: '1:1', n, text: 'x' }));
  const { container } = render(<MushafLines data={{ page: 1, lines: [words] } as unknown as MushafPage}
    renderLine={(line, index) => <div data-line={index + 1}>{line.map((_, i) => <span key={i}>x</span>)}</div>} />);
  const line = container.querySelector('[data-line]')!;
  const total = Array.from(line.children).reduce((sum, word) => sum + width(word), 0);
  expect(total).toBeLessThanOrEqual(300);
  expect(fitOf(line)).toBeGreaterThan(0.5); // and no smaller than it needs to be
});

it('UI-03a: in Dawn and Dusk the printed page draws its glyphs from their outlines, so the page 1 ayah markers have no blob at 1x', () => {
  const css = readFileSync('src/routes/quran/Reader.module.css', 'utf8');
  const themed = css.match(/\[data-look="dusk"\]\)\)\s*\.printed\s*\{([^}]*)\}/)?.[1] ?? '';
  expect(themed).toMatch(/text-rendering:\s*geometricPrecision/);
  // Plain and looks-off stay as main.
  expect(css.match(/\n\.printed\s*\{([^}]*)\}/)?.[1] ?? '').not.toMatch(/text-rendering/);
});
