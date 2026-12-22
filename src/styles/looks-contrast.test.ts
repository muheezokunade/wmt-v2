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

// Reviewer on #27 (20 Dec, a11y-compose-goal): the New post screen's Publish pill and its subline.
describe('A11Y-COMPOSE New post text reaches AA in Dawn and Dusk', () => {
  const compose = readFileSync('src/routes/feed/Compose.module.css', 'utf8');
  const rule = (selector: string) => compose.split(`\n${selector} {`)[1]?.split('}')[0] ?? '';
  const hex = (palette: string, name: string) => new RegExp(`--${name}: #([0-9a-f]{6});`, 'i').exec(palette)?.[1];
  const shared = css.split('html:is([data-look="dawn"], [data-look="dusk"]) {').slice(1).join('');
  const orange = /--look-orange: #([0-9a-f]{6});/i.exec(shared)?.[1] ?? '';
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

  it('A11Y-COMPOSE-2: the subline under the writing box meets 4.5:1 on the rant tint in Dawn', () => {
    const foot = /color: ([^;]+);/.exec(compose.split('.boxFoot {')[1] ?? '')?.[1] ?? '';
    expect(foot).toBe('var(--ink-muted)');
    const dawn = css.split('[data-look="dawn"] {')[1]?.split('}')[0] ?? '';
    const muted = /--ink-muted: rgba\(28,36,51,([\d.]+)\);/.exec(dawn)?.[1];
    const tint = mix(orange, hex(dawn, 'look-base')!, 0.12);
    expect(ratio(brightness(mix(hex(dawn, 'ink')!, tint, Number(muted))), brightness(tint))).toBeGreaterThanOrEqual(4.5);
  });

  it('A11Y-COMPOSE-5: the prompt over the empty writing box meets 4.5:1 on the rant tint in Dawn and Dusk', () => {
    for (const name of ['hintBig', 'hintSmall']) {
      expect(/color: ([^;]+);/.exec(compose.split(`.${name} {`)[1] ?? '')?.[1], name).toBe('var(--ink-muted)');
    }
    for (const look of ['dawn', 'dusk']) {
      const palette = css.split(`[data-look="${look}"] {`)[1]?.split('}')[0] ?? '';
      const muted = /--ink-muted: rgba\((\d+),(\d+),(\d+),([\d.]+)\);/.exec(palette)!;
      const fg = [muted[1], muted[2], muted[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('');
      const tint = mix(orange, hex(palette, 'look-base')!, 0.12);
      expect(ratio(brightness(mix(fg, tint, Number(muted[4]))), brightness(tint)), look).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('A11Y-COMPOSE-6: in Plain, the prompt and the line under the writing box meet AA on the rant tint', () => {
    // Plain is what most members see; the Reviewer chose to change Plain on this screen (#27, 20 Dec).
    for (const name of ['hintBig', 'hintSmall', 'boxFoot']) {
      const rule = compose.split(`.${name} {`)[1]?.split('}')[0] ?? '';
      expect(/color: ([^;]+);/.exec(rule)?.[1], name).toBe('var(--ink-muted)');
    }
    const tokens = readFileSync('src/styles/tokens.css', 'utf8');
    const muted = /--ink-muted: #([0-9a-f]{6});/i.exec(tokens)![1]!;
    const tint = /--tint-money: #([0-9a-f]{6});/i.exec(tokens)![1]!;
    expect(ratio(brightness(muted), brightness(tint))).toBeGreaterThanOrEqual(4.5);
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
