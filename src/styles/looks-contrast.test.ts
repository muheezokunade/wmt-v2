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

// Reviewer on #616 (20 Dec): the translucent --surface let the sky photo show through the first post's header.
describe('RANT-LINKEDIN-R1 community posts sit on an opaque card in Dawn and Dusk', () => {
  const social = readFileSync('src/components/ui/Social.module.css', 'utf8');
  const feed = readFileSync('src/routes/feed/Feed.module.css', 'utf8');
  const rule = (file: string, selector: string) => file.split(`\n${selector} {`)[1]?.split('}')[0] ?? '';

  it('the post and the start-a-post card are drawn on --look-post', () => {
    expect(rule(social, '.post')).toMatch(/background: var\(--look-post, var\(--surface\)\);/);
    expect(rule(feed, '.start')).toMatch(/background: var\(--look-post, var\(--surface\)\);/);
  });

  it.each(['dawn', 'dusk'])('%s: --look-post is a solid colour that its text reads on', (look) => {
    const palette = css.split(`[data-look="${look}"] {`)[1]?.split('}')[0] ?? '';
    const post = /--look-post: #([0-9a-f]{6}|[0-9a-f]{3});/i.exec(palette)?.[1];
    expect(post, `${look}: --look-post must be a solid hex colour`).toBeDefined();
    for (const fg of ['ink', 'look-label', 'look-accent-text']) {
      const hex = new RegExp(`--${fg}: #([0-9a-f]{6}|[0-9a-f]{3});`, 'i').exec(palette)?.[1];
      const [a, b] = [brightness(hex!), brightness(post!)];
      expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), `${look}: ${fg} on --look-post`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

// COMMUNITY-MOCKUP (20 Dec): each post kind's tag, beside the author's name, reads on its own colour.
describe('COMMUNITY-MOCKUP post kind tags meet WCAG AA', () => {
  it.each(['dawn', 'dusk'])('%s: every tag colour pair', (look) => {
    const palette = css.split(`[data-look="${look}"] {`)[1]?.split('}')[0] ?? '';
    const hex = (name: string) => {
      const match = new RegExp(`--${name}: #([0-9a-f]{6}|[0-9a-f]{3});`, 'i').exec(palette);
      if (!match?.[1]) throw new Error('Missing hex palette token: ' + name);
      return brightness(match[1]);
    };
    for (const kind of ['rant', 'dua', 'wins', 'deeds']) {
      const [a, b] = [hex(`look-tag-${kind}-fg`), hex(`look-tag-${kind}-bg`)];
      expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), `${look}: ${kind} tag`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
