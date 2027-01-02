import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// SEE-THROUGH (Reviewer, #830 29 Dec 20:06): the website's phone menu was a full-screen sheet painted with --surface,
// which is 6% white in Dusk and 86% in Dawn, so the page showed through and its button was white on white. No test opened
// it in Dusk. This one reads every rule that puts something over a page (position: fixed or sticky, and every <dialog>'s
// own sheet) and works out, for Dawn and for Dusk, what it is painted with: the look's own tokens, its own override rules
// (html:is([data-look=…])), any layers under it. Something that lets the page through must be in SEE_THROUGH below, with
// what was measured in a browser (Dusk and Dawn at 390, over a page with words behind it), or the test fails. So the next
// sheet, bar or menu can't come in see-through without someone measuring it. The table of what was measured is see-through.md.

type Look = 'dawn' | 'dusk';
const LOOKS: Look[] = ['dawn', 'dusk'];

/** Measured on 29 Dec (#1035 with main, the Saturday made-up data): see-through is the share of the page that reaches
 *  the eye through it; every word on it was at least the contrast given, over the real page behind. */
const SEE_THROUGH: Record<string, { looks: Look[]; measured: string }> = {
  // Over the page, and readable: little comes through, and their words clear 4.5:1 over the real page with words behind.
  'src/app/AppShell.module.css .nav': { looks: ['dawn', 'dusk'], measured: 'tab bar: 6% (Dawn) and 14% (Dusk) comes through; its words 4.9:1 and 9.7:1' },
  'src/app/AppShell.module.css .rail': { looks: ['dawn', 'dusk'], measured: 'left menu from 1024px: 6% and 14%; its words 14.5:1 and 17.4:1' },
  'src/routes/goals/Goals.module.css .saveBar': { looks: ['dawn', 'dusk'], measured: 'goal editor: 3% and 6% on average (6% and 14% at most); its button 15.6:1 and 17.4:1' },
  'src/routes/welcome/Welcome.module.css .read': { looks: ['dawn', 'dusk'], measured: "Welcome's last step, blurred 10px: 4% and 9% (6% and 14% at most); its words 4.95:1 and 9.9:1" },
  'src/routes/adhkaar/Adhkaar.module.css .foot': { looks: ['dawn', 'dusk'], measured: 'the counting button\'s bar: only its top 18px fades, and solid below (2 January); Back and Skip start 40px down or more, and the button is solid itself' },
  'src/routes/goals/GoalSteps.module.css .foot': { looks: ['dawn', 'dusk'], measured: 'setting a goal: only its top 14px fades, and solid below (2 January); its words and button start 16px down' },
  'src/routes/goals/GoalSteps.module.css .done::before': { looks: ['dawn', 'dusk'], measured: "the sky behind the saved goal's own words: it's under the page, not over it" },
  // Beside the page in their own column (laptop widths): nothing scrolls under them, so only the page's own colour comes through.
  'src/app/AppShell.module.css .adminNav': { looks: ['dawn', 'dusk'], measured: "admin menu at 1280: 14% and 91% of the page's own colour; its words 5.1:1 and 8.5:1" },
  'src/routes/admin/Admin.module.css .split .detail': { looks: ['dawn', 'dusk'], measured: 'Members and Missed days detail at 1280: 11% and 93%; its words (enabled) 5.1:1 and 8.5:1' },
  'src/routes/admin/Payments.module.css .body[data-open] .member': { looks: ['dawn', 'dusk'], measured: "Payments' member at 1280: 14% and 94%; its words 6.2:1 and 10.3:1" },
  'src/routes/store/Store.module.css .bigPicture': { looks: ['dawn', 'dusk'], measured: "a product's picture from 820px, with no words of its own; the product's text is in the next column and never passes under it" },
  // Scrims: they dim the page on purpose and hold no words. The sheet over each is solid (0.1% comes through, words 8:1 and up).
  'src/components/ui/Sheet.module.css .backdrop': { looks: ['dawn', 'dusk'], measured: 'scrim under every Sheet' },
  'src/routes/goals/CoachPanel.module.css .over': { looks: ['dawn', 'dusk'], measured: "scrim under the coach's panel, or on a laptop its place in the corner; the panel in it is solid (31 Dec: 0.0% at 390 and 1280)" },
  'src/routes/today/BeltSheet.module.css .backdrop': { looks: ['dawn', 'dusk'], measured: 'scrim under the belt sheet' },
  'src/routes/today/TickSheet.module.css .backdrop': { looks: ['dawn', 'dusk'], measured: 'scrim under the tick sheet' },
};

const files: string[] = [];
(function walk(dir: string) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (name.endsWith('.css')) files.push(path);
  }
})('src');

// The looks' tokens, and the plain ones under them.
const looksCss = readFileSync('src/styles/looks.css', 'utf8');
const tokensCss = readFileSync('src/styles/tokens.css', 'utf8');
const block = (css: string, head: string) => css.split(head)[1]?.split('\n}')[0] ?? '';
const tokens = (text: string) => Object.fromEntries([...text.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
const TOKENS: Record<Look, Record<string, string>> = {
  dawn: { ...tokens(block(tokensCss, ':root {')), ...tokens(block(looksCss, ':root {')), ...tokens(block(looksCss, '[data-look="dawn"] {')) },
  dusk: { ...tokens(block(tokensCss, ':root {')), ...tokens(block(looksCss, ':root {')), ...tokens(block(looksCss, '[data-look="dusk"] {')) },
};

/** var(--x, fallback), resolved in a look (a token set inside the rule itself wins). */
function resolve(value: string, look: Look, local: Record<string, string> = {}, depth = 0): string {
  if (depth > 8) return value;
  return value.replace(/var\(--([\w-]+)(?:,\s*((?:[^()]|\([^()]*(?:\([^()]*\))?[^()]*\))*))?\)/g, (_, name: string, fallback?: string) => {
    const v = local[name] ?? TOKENS[look][name] ?? fallback ?? 'transparent';
    return resolve(v, look, local, depth + 1);
  });
}

/** The top-level comma-separated layers of a background. */
function layers(value: string): string[] {
  const out: string[] = []; let depth = 0, start = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '(') depth++;
    else if (value[i] === ')') depth--;
    else if (value[i] === ',' && depth === 0) { out.push(value.slice(start, i).trim()); start = i + 1; }
  }
  out.push(value.slice(start).trim());
  return out;
}

/** Whether a colour or a background layer hides what is under it. */
function solid(layer: string): boolean {
  const v = layer.trim().toLowerCase();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(v)) return true;
  if (/^#([0-9a-f]{4}|[0-9a-f]{8})$/.test(v)) return /^#(...f|......ff)$/.test(v);
  if (/^rgba?\(/.test(v)) { const n = v.match(/[\d.]+%?/g) ?? []; const a = n[3]; return a === undefined || (a.endsWith('%') ? parseFloat(a) >= 100 : parseFloat(a) >= 1); }
  if (/^(white|black|canvas)$/.test(v)) return true;
  if (/^linear-gradient\(/.test(v)) {
    const inner = v.slice(v.indexOf('(') + 1, v.lastIndexOf(')'));
    const stops = layers(inner).filter((s) => !/^(\d+deg|to\s)/.test(s)).map((s) => s.replace(/\s+[\d.]+%$/, ''));
    return stops.length > 0 && stops.every(solid);
  }
  return false;   // transparent, color-mix with transparent, url(), image-set(), none, anything unknown
}
const opaque = (background: string) => layers(background).some(solid);

type Rule = { file: string; selector: string; body: string };
function rules(file: string): Rule[] {
  const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Rule[] = []; const stack: string[] = []; let buf = '';
  for (const ch of css) {
    if (ch === '{') { stack.push(buf.trim()); buf = ''; }
    else if (ch === '}') { const sel = stack.pop() ?? ''; if (!sel.startsWith('@') && buf.trim()) out.push({ file, selector: sel, body: buf }); buf = ''; }
    else buf += ch;
  }
  return out;
}
const decl = (body: string, prop: string) => [...body.matchAll(new RegExp(`(?:^|;|\\s)${prop}\\s*:\\s*([^;]+)`, 'g'))].map((m) => m[1]!.trim()).at(-1);
const localTokens = (body: string) => tokens(body);
/** A selector without its :global(…) parts (brackets inside them included). */
function local(selector: string): string {
  let out = '', i = 0;
  while (i < selector.length) {
    if (selector.startsWith(':global(', i)) { let depth = 0; for (i += 7; i < selector.length; i++) { if (selector[i] === '(') depth++; else if (selector[i] === ')' && --depth === 0) { i++; break; } } }
    else out += selector[i++];
  }
  return out;
}
/** What a rule is about once its look prefix is taken away: ":global(html[data-look=dusk]) .bar" is about ".bar". */
const subjects = (selector: string) => local(selector).split(',').map((part) => part.replace(/\s+/g, ' ').trim());
const forLook = (selector: string, look: Look) => /data-look/.test(selector) ? new RegExp(`data-look=["']?${look}`).test(selector) : null;
const key = (file: string, selector: string) => `${file.replaceAll('\\', '/')} ${subjects(selector)[0]}`;

const overlays: Array<{ key: string; look: Look; see: boolean; why: string }> = [];
for (const file of files) {
  if (file.endsWith('.test.css')) continue;
  const all = rules(file);
  for (const r of all) {
    const pos = decl(r.body, 'position');
    if (!(pos === 'fixed' || pos === 'sticky')) continue;
    if (forLook(r.selector, 'dawn') !== null) continue;   // a look's own rule is read below, with its base rule
    const id = key(file, r.selector);
    for (const look of LOOKS) {
      // The base rule, then every rule for this look about the same class in the same file.
      let background = decl(r.body, 'background') ?? decl(r.body, 'background-color');
      let position = pos; const local = localTokens(r.body);
      for (const o of all) {
        if (o === r || forLook(o.selector, look) !== true || !subjects(o.selector).some((part) => subjects(r.selector).includes(part))) continue;
        background = decl(o.body, 'background') ?? decl(o.body, 'background-color') ?? background;
        position = decl(o.body, 'position') ?? position;
        Object.assign(local, localTokens(o.body));
      }
      if (position !== 'fixed' && position !== 'sticky') continue;   // in this look it isn't over the page
      const painted = background ? resolve(background, look, local) : 'transparent';
      overlays.push({ key: id, look, see: !opaque(painted), why: background ? `${background} → ${painted}` : 'no background of its own' });
    }
  }
}

describe('SEE-THROUGH: nothing over a page lets the page through in Dawn or Dusk without being measured', () => {
  it('finds the overlays (the reader works)', () => {
    expect(overlays.length).toBeGreaterThan(20);
    expect(overlays.some((o) => o.key.endsWith('Website.module.css .menuSheet'))).toBe(true);
  });

  it.each(LOOKS)('%s: every see-through one is listed, with what was measured', (look) => {
    const seeing = overlays.filter((o) => o.look === look && o.see);
    const unlisted = seeing.filter((o) => !SEE_THROUGH[o.key]?.looks.includes(look)).map((o) => `${o.key}: ${o.why}`);
    expect(unlisted, 'Something over the page lets it through: paint it solid in this look, or measure it and list it').toEqual([]);
  });

  it.each(LOOKS)('%s: nothing is listed that is solid now (the list stays true)', (look) => {
    const listed = Object.entries(SEE_THROUGH).filter(([, v]) => v.looks.includes(look)).map(([k]) => k);
    const solidNow = listed.filter((k) => !overlays.some((o) => o.key === k && o.look === look && o.see));
    expect(solidNow).toEqual([]);
  });

  it('the website\'s phone menu is solid in both looks (MENU-SOLID, #1056)', () => {
    for (const look of LOOKS) expect(overlays.find((o) => o.key.endsWith('Website.module.css .menuSheet') && o.look === look)?.see, look).toBe(false);
  });

  it('the reader would have caught tonight\'s fault: --surface alone is see-through in both looks', () => {
    for (const look of LOOKS) expect(opaque(resolve('var(--surface)', look)), look).toBe(false);
    for (const look of LOOKS) expect(opaque(resolve('linear-gradient(var(--surface), var(--surface)), var(--look-base)', look)), look).toBe(true);
  });
});
