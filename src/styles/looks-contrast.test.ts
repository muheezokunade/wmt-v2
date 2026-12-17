import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function rgb(hex: string): number[] {
  const value = hex.length === 3 ? [...hex].map((digit) => digit.repeat(2)).join('') : hex;
  return (value.match(/../g) ?? []).map((pair) => parseInt(pair, 16) / 255);
}

function brightness(hex: string): number {
  return rgb(hex).reduce((total, channel, index) => total
    + [0.2126, 0.7152, 0.0722][index]! * (channel <= 0.04045
      ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4), 0);
}

const css = readFileSync('src/styles/looks.css', 'utf8');

describe('TH-01 solid palette text (photo and glass are checked separately)', () => {
  it.each(['dawn', 'dusk'])('%s pairs meet WCAG AA for small text', (look) => {
    const palette = css.split(`[data-look="${look}"] {`)[1]?.split('}')[0] ?? '';
    const value = (name: string) => {
      const match = new RegExp(`--${name}: #([0-9a-f]{6}|[0-9a-f]{3});`, 'i').exec(palette);
      if (!match?.[1]) throw new Error('Missing hex palette token: ' + name);
      return brightness(match[1]);
    };
    const pairs = [
      ['ink', 'look-base'],
      ['look-label', 'look-base'],
      ['look-accent-text', 'look-base'],
      ['danger', 'look-base'],
      ['look-primary-ink', 'look-primary'],
    ];
    for (const [fg, bg] of pairs) {
      const [a, b] = [value(fg!), value(bg!)];
      expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), `${look}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
