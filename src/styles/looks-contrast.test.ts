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

// Reviewer on #27 (20 Dec, a11y-compose-goal): the New post screen's Publish pill and its subline.
describe('A11Y-COMPOSE New post text reaches AA in Dawn and Dusk', () => {
  const compose = readFileSync('src/routes/feed/Compose.module.css', 'utf8');
  const rule = (selector: string) => compose.split(`\n${selector} {`)[1]?.split('}')[0] ?? '';
  const hex = (palette: string, name: string) => new RegExp(`--${name}: #([0-9a-f]{6});`, 'i').exec(palette)?.[1];
  const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const mix = (fg: string, bg: string, alpha: number) => {
    const [f, g] = [rgb(fg), rgb(bg)];
    return f.map((v, i) => Math.round((v * alpha + g[i]! * (1 - alpha)) * 255).toString(16).padStart(2, '0')).join('');
  };

  it('A11Y-COMPOSE-1, N-01: Publish is the app’s one main button, and its words meet 4.5:1', () => {
    expect(rule('.publish')).toMatch(/background: var\(--look-primary, var\(--ink\)\);\n {2}color: var\(--look-primary-ink, var\(--surface\)\);/);
    for (const look of ['dawn', 'dusk']) {
      const palette = css.split(`[data-look="${look}"] {`)[1]?.split('}')[0] ?? '';
      const [ground, ink] = ['look-primary', 'look-primary-ink'].map((name) => /^(?:#fff)$/.test(new RegExp(`--${name}: ([^;]+);`).exec(palette)?.[1] ?? '') ? 'ffffff' : hex(palette, name));
      expect(ratio(brightness(ink!), brightness(ground!)), `${look}: Publish`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('A11Y-COMPOSE-5: the question in the empty writing box, and the quiet lines, meet 4.5:1 in Dawn and Dusk', () => {
    for (const name of ['.text::placeholder', '.note', '.who small']) expect(/color: ([^;]+);/.exec(rule(name))?.[1], name).toBe('var(--ink-muted)');
    for (const look of ['dawn', 'dusk']) {
      const palette = css.split(`[data-look="${look}"] {`)[1]?.split('}')[0] ?? '';
      const muted = /--ink-muted: rgba\((\d+),(\d+),(\d+),([\d.]+)\);/.exec(palette)!;
      const fg = [muted[1], muted[2], muted[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('');
      const grounds = [hex(palette, 'look-base')!, hex(palette, 'look-post') ?? 'ffffff'];
      for (const ground of grounds) expect(ratio(brightness(mix(fg, ground, Number(muted[4]))), brightness(ground)), `${look} on ${ground}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

// COMMUNITY-MOCKUP-ZOOM (#636 High contrast, 21 Dec): at 200% text the start-a-post box's one-line prompt set the
// feed column's minimum width, so the column ran 158px past a 390 screen and the post actions (Share, Save) with it.
describe('COMMUNITY-MOCKUP-ZOOM the feed column never grows past the screen at 200% text', () => {
  const social = readFileSync('src/components/ui/Social.module.css', 'utf8');
  const feed = readFileSync('src/routes/feed/Feed.module.css', 'utf8');
  const rule = (file: string, selector: string) => file.split(`\n${selector} {`)[1]?.split('}')[0] ?? '';

  it('COMMUNITY-MOCKUP-ZOOM-1: the feed is one column that may shrink below its content, so long one-line text is cut, not widening the page', () => {
    expect(rule(feed, '.feed')).toMatch(/grid-template-columns: minmax\(0, 1fr\);/);
  });

  it('COMMUNITY-MOCKUP-ZOOM-3: the start-a-post prompt wraps onto a second line at 200% text instead of being cut off', () => {
    const box = rule(feed, '.startBox');
    expect(box).toMatch(/white-space: normal;/);
    expect(box).not.toMatch(/text-overflow: ellipsis|overflow: hidden/);
  });

  it('COMMUNITY-MOCKUP-ZOOM-2: the post actions wrap to a second line rather than run off the side', () => {
    expect(rule(social, '.actions')).toMatch(/flex-wrap: wrap;/);
  });
});

// Reviewer on #27 (22 Dec): "New to WMT?" on Sign in was 3.6 in Dusk on a laptop, where the sunset sits behind the form.
describe('Sign in, in Dusk on a wide window', () => {
  it('a shade over the sky makes its soft white words read at 4.5 on the sunset’s brightest colour', () => {
    const auth = readFileSync('src/routes/auth/AuthScreen.module.css', 'utf8');
    const wide = auth.split('@media (min-aspect-ratio: 1/1) {')[1] ?? '';
    const shade = Number(/\[data-look="dusk"\]\) \.shade \{[^}]*rgba\(20,17,24,(\.\d+)\)/.exec(wide)?.[1] ?? 0);
    const sunset = [0xb3, 0x79, 0x82]; // the brightest colour behind those words on `main`, measured from 1440 to 1920 wide
    const under = (alpha: number) => sunset.map((v, i) => v * (1 - alpha) + [20, 17, 24][i]! * alpha);
    const hex = (c: number[]) => c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
    const reads = (bg: number[]) => (brightness(hex(bg.map((v) => 255 * 0.85 + v * 0.15))) + 0.05) / (brightness(hex(bg)) + 0.05);
    expect(reads(under(0))).toBeLessThan(4.5);
    expect(reads(under(shade))).toBeGreaterThanOrEqual(4.5);
  });
});

// Reviewer, 2 Jan: on a weak line the sky picture hadn't come, and Dawn's dark words stood on the plain page's dark photo colour.
describe('Sign in and Reconnecting, when the sky picture doesn’t come', () => {
  it('with a look on, the look’s own colour is behind its words', () => {
    const auth = readFileSync('src/routes/auth/AuthScreen.module.css', 'utf8');
    const photo = /data-look="dawn"\], \[data-look="dusk"\]\)\) \.photo \{([^}]*)\}/.exec(auth)?.[1];
    expect(photo).toContain('background-color: var(--look-base);');
  });
});
