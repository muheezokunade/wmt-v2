import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Logo } from './Logo';

describe('Logo', () => {
  it('keeps the official aspect ratio (never stretched)', () => {
    render(<Logo variant="coloured" height={40} />);
    const img = screen.getByRole('img', { name: 'We Move Tomorrow' });
    expect(img.getAttribute('height')).toBe('40');
    expect(img.getAttribute('width')).toBe(String(Math.round((40 * 372) / 275)));
  });

  it('keeps the mark aspect ratio', () => {
    render(<Logo variant="mark" height={55} alt="WMT mark" />);
    expect(screen.getByRole('img', { name: 'WMT mark' }).getAttribute('width')).toBe('94');
  });
});

describe('brand files', () => {
  const official = (name: string) => readFileSync(`brand/official/${name}`, 'utf8');
  const asset = (name: string) => readFileSync(`src/assets/brand/${name}`, 'utf8');

  it('ships the three official files unchanged', () => {
    expect(asset('wmt-coloured.svg')).toBe(official('WMT COLOURED.svg'));
    expect(asset('wmt-white.svg')).toBe(official('WMT WHITE.svg'));
    expect(asset('wmt-black.svg')).toBe(official('WMT BLACK.svg'));
    expect(readFileSync('public/brand/wmt-coloured.svg', 'utf8')).toBe(official('WMT COLOURED.svg'));
    expect(asset('wmt-mark-coloured.svg')).toBe(official('coloured Logo solo.svg'));
    expect(asset('wmt-mark-white.svg')).toBe(official('white Logo solo.svg'));
    expect(asset('wmt-mark-black.svg')).toBe(official('black Logo solo.svg'));
  });

  it('builds derived files only from official path data', () => {
    const officialPaths = new Set(
      ['WMT COLOURED.svg', 'WMT WHITE.svg', 'WMT BLACK.svg', 'coloured Logo solo.svg'].flatMap((f) =>
        [...official(f).matchAll(/<path\b[\s\S]*?\/>/g)].map((m) => m[0]),
      ),
    );
    for (const name of ['wmt-coloured-on-light.svg']) {
      const paths = [...asset(name).matchAll(/<path\b[\s\S]*?\/>/g)].map((m) => m[0]);
      expect(paths.length).toBeGreaterThan(0);
      for (const p of paths) expect(officialPaths.has(p)).toBe(true);
    }
  });
});
