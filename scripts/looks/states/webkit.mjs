/**
 * Safari's engine: every route and state in Dawn and Dusk at 390 and 820 in WebKit, with Chromium beside it. A problem
 * counts only when Chromium doesn't have it; one that WebKit also shows on main is marked "main too".
 */
import { blind, launch, open, origins, painted, report, save, shoot, sideways, stayAtTop, widths } from './harness.mjs';
import { listedElsewhere, runSteps, secondHalf } from '../second-half.mjs';
import { areas } from './states.mjs';
import sharp from 'sharp';

const main = [
  ['today', '/dev/today'], ['today-overdue', '/dev/today?overdue'], ['today-locked', '/dev/today?locked'], ['today-first-day', '/dev/today?new'],
  ['goals', '/dev/goals'], ['goal-new', '/dev/goals/new'], ['goals-plan', '/dev/goals/plan'], ['community', '/dev/community'], ['quran', '/dev/quran'],
  ['you', '/dev/you'], ['family', '/dev/family'], ['close', '/dev/today/close'], ['settings', '/dev/you/settings'], ['notifications', '/dev/today/notifications'],
  ['sheet', '/dev/today', [['click', 'button', /^About the (built-in|five) prayers$/]]],
];
const list = [
  ...[...main, ...listedElsewhere, ...secondHalf].map(([name, pathname, steps, width]) => ({ name, pathname, options: { signedOut: pathname.startsWith('/signin') }, steps: (page) => runSteps(page, steps), width })),
  ...Object.entries(areas).flatMap(([area, states]) => states.map(([name, pathname, { steps, ...options }]) => ({ name: `${area}: ${name}`, pathname, options, steps }))),
];
const only = new RegExp(process.env.LOOKS_ROUTE_FILTER ?? '');
const [part, parts] = (process.env.LOOKS_PART ?? '1/1').split('/').map(Number);
const still = () => document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '* { transition: none !important; }'; document.head.append(s); });
/** The code screen opens only after an address was given. */
const emailed = () => { sessionStorage.setItem('wmt.signin.email', 'member@example.test'); sessionStorage.setItem('wmt.signin.sent_at', '1'); sessionStorage.setItem('wmt.signin.sends', '1'); };
const engines = { webkit: await launch('webkit'), chromium: await launch('chromium') };
const BAR = { plain: '#ffffff', dawn: '#f6f1e8', dusk: '#141118' };

async function capture(engine, item, look, width, origin = origins.on) {
  const { ctx, page, errors } = await open(engines[engine], { origin, pathname: item.pathname, look, width, ...(item.pathname.includes('/read') ? { init: still } : item.pathname === '/signin/code' ? { init: emailed } : {}), ...item.options });
  try {
    if (item.steps) await item.steps(page);
    await page.evaluate(() => document.activeElement?.blur?.());
    await stayAtTop(page);
    const facts = await page.evaluate(() => {
      const app = document.querySelector('[data-wmt-app-main]') ?? document.getElementById('root');
      const nav = document.querySelector('nav[aria-label="Main"]');
      const box = nav?.getBoundingClientRect();
      const glass = [...document.querySelectorAll('body *')].filter((el) => {
        const c = getComputedStyle(el);
        return [c.backdropFilter, c.webkitBackdropFilter].some((v) => v && v !== 'none');
      }).length;
      const blocks = [...document.querySelectorAll('body *')].filter((el) => !el.closest('svg *')).map((el) => ({
        name: `${el.tagName.toLowerCase()}.${String(el.className?.baseVal ?? el.className).split(' ')[0]}`, tall: Math.round(el.getBoundingClientRect().height), top: Math.round(el.getBoundingClientRect().top), inside: el.querySelectorAll('*').length,
      }));
      return {
        blocks, install: Math.round(document.getElementById('install-title')?.closest('section')?.getBoundingClientRect().height ?? 0), look: document.documentElement.dataset.look, bar: document.querySelector('meta[name="theme-color"]').content, height: document.documentElement.scrollHeight,
        photo: /url\(/.test(getComputedStyle(app, '::before').backgroundImage), glass,
        nav: nav && getComputedStyle(nav).position === 'fixed' ? Math.round(innerHeight - box.bottom) : null,
      };
    });
    // The picture first: measuring the text hides it, and WebKit can still be showing it hidden in the next picture.
    const image = await shoot(page, { fullPage: false });
    const ink = await painted(page, image);
    return { facts, errors, read: ink.read, low: ink.low, wrong: ink.wrong, over: await sideways(page), image };
  } finally { await ctx.close(); }
}
const apart = async (w, c) => {
  const [a, b] = await Promise.all([small(w.image), small(c.image)]);
  return Math.round((a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length) * 10) / 10;
};
const small = (png) => sharp(png).removeAlpha().resize(130, 190, { fit: 'fill' }).blur(1).raw().toBuffer();
/** Where a difference in height comes from: the smallest blocks that differ. */
const taller = (w, c) => {
  if (w.length !== c.length) return ` (${w.length} blocks, Chromium ${c.length})`;
  const off = w.map((b, i) => ({ ...b, was: c[i].tall, by: b.tall - c[i].tall })).filter((b) => Math.abs(b.by) > 5).sort((a, b) => a.inside - b.inside || Math.abs(b.by) - Math.abs(a.by));
  return off.length ? ' (' + off.slice(0, 4).map((b) => `${b.name} ${b.was} to ${b.tall}`).join(', ') + ')' : '';
};
/** Where a picture that differs starts to differ: the first block that isn't in the same place. */
const moved = (w, c) => {
  if (w.length !== c.length) return ` (${w.length} blocks, Chromium ${c.length})`;
  const i = w.findIndex((b, n) => Math.abs(b.top - c[n].top) > 1 || Math.abs(b.tall - c[n].tall) > 1);
  return i < 0 ? ' (every block in the same place before the picture)' : ` (first: ${w[i].name} at ${w[i].top}, ${w[i].tall} tall; Chromium ${c[i].top}, ${c[i].tall})`;
};
/** An iPhone or iPad is also shown how to put WMT on the home screen (InstallCard). A page taller by no more than that card and its gap is as meant. */
const onlyTheInstallCard = (w, c) => w.install > 0 && c.install === 0 && w.height > c.height && w.height - c.height <= w.install + 32;
const problemsOf = (w, c, look) => {
  const out = [];
  if (w.facts.look !== look) out.push('showed ' + w.facts.look);
  if (w.facts.bar !== BAR[look]) out.push('bar colour ' + w.facts.bar);
  if (w.facts.photo !== c.facts.photo) out.push('hero photo ' + (w.facts.photo ? 'only here' : 'missing'));
  if (w.facts.glass !== c.facts.glass) out.push(`frosted glass on ${w.facts.glass} elements, Chromium ${c.facts.glass}`);
  if (w.facts.nav !== c.facts.nav) out.push(`bottom nav ${w.facts.nav}px from the bottom, Chromium ${c.facts.nav}`);
  if (Math.abs(w.facts.height - c.facts.height) > Math.max(24, c.facts.height * 0.03) && !onlyTheInstallCard(w.facts, c.facts)) out.push(`page ${w.facts.height}px tall, Chromium ${c.facts.height}${taller(w.facts.blocks, c.facts.blocks)}`);
  out.push(...blind(w.read, c.read));
  if (w.over > c.over + 1) out.push(`${w.over}px wider than the screen`);
  // A reading a hair under the limit in one engine only is letter shape, not colour.
  const seen = new Set(c.low.map((l) => l.replace(/ [\d.]+ of .*/, '')));
  for (const l of w.low) if (!seen.has(l.replace(/ [\d.]+ of .*/, ''))) out.push('painted contrast ' + l);
  for (const t of w.wrong) if (!c.wrong.includes(t)) out.push(t);
  for (const e of w.errors) if (!c.errors.includes(e)) out.push('page error ' + e);
  return out;
};

/**
 * Differences in the pictures looked at by eye on 17 Dec and put down to the engines, not the looks. Only the
 * picture comparison is set aside for these; everything else above is still checked, and each is printed.
 */
const explained = (name) => /^(quran-reader|recitation)/.test(name) ? 'the Qur’an font is blocked here, so each browser draws the page in its own stand-in'
  : name === 'welcome-5' ? 'a line breaks one word later, which moves the rest up'
  : /^welcome-4(-error)?$/.test(name) ? 'a sentence takes a third line here, which moves the rest down 24px (looked at on 22 and 26 Dec)'
  : name === 'missed-voice' ? 'the fifth point fits on one line here; Chromium breaks before its last "…", which moves the rest down 24px (looked at on 23 Dec)'
  : name === 'admin-missed-none' ? 'the first tile\'s "0 voice notes · 0 buddy notes · 0 donations" takes a third line in the checks\' Chromium, which moves the rest down 18px (measured on 2 Jan)' : '';
const rows = [];
async function check(item, look, width) {
  const problems = [];
  let gap = null;
  try {
    const c = await capture('chromium', item, look, width);
    let w;
    try { w = await capture('webkit', item, look, width); } catch (error) { problems.push('WebKit could not reach it: ' + error.message.split('\n')[0]); }
    if (w) {
      problems.push(...problemsOf(w, c, look));
      gap = await apart(w, c);
      // Text read as unreadable only once is WebKit still showing it hidden; real ones read the same again.
      if (problems.some((p) => p.startsWith('painted'))) {
        const again = (await capture('webkit', item, look, width)).low.map((l) => l.replace(/ [\d.]+ of .*/, ''));
        for (const p of problems.filter((x) => x.startsWith('painted') && !again.some((l) => x.includes(l)))) problems.splice(problems.indexOf(p), 1);
      }
      if (gap > 9) {
        if (explained(item.name)) console.log(`set aside: ${item.name} ${width} ${look} looks different from Chromium (${gap}): ${explained(item.name)}`);
        else problems.push(`looks different from Chromium (${gap})${moved(w.facts.blocks, c.facts.blocks)}`);
      }
      const name = `${width}-${item.name}-${look}`.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
      await save('webkit-' + name, w.image);
      if (problems.length) await save('chromium-' + name, c.image);
    }
    if (problems.length) {
      // The same screen on main, to tell what the looks add from what Safari showed already.
      try {
        const [wm, cm] = [await capture('webkit', item, 'plain', width, origins.main), await capture('chromium', item, 'plain', width, origins.main)];
        // Class names carry a hash that differs between the two, so the blocks named after a height are left out.
        const plain = (p) => p.replace(/ \([^()]*\.[^()]*\)$/, '').replace(/[\d.]+/g, '#');
        const before = new Set(problemsOf(wm, cm, 'plain').map(plain));
        // A screen where hardly any text was read wasn't checked, so it's never set aside as main's too.
        // As different on main, give or take a third: the same engine difference, not the look.
        const was = await apart(wm, cm);
        if (gap !== null && gap > 9 && was > gap * 0.67) before.add(plain(`looks different from Chromium (${gap})`));
        for (let i = 0; i < problems.length; i += 1) if (!problems[i].startsWith('could read only') && before.has(plain(problems[i]))) problems[i] = 'main too: ' + problems[i];
        if (problems[0].startsWith('WebKit could not')) problems.push('but it can on main');
      } catch (error) {
        problems.push('main: ' + error.message.split('\n')[0]);
      }
    }
  } catch (error) { problems.push('Chromium could not reach it: ' + error.message.split('\n')[0]); }
  rows.push({ state: item.name, width, look, problems: problems.filter((p) => !p.startsWith('main too')), mainToo: problems.filter((p) => p.startsWith('main too')), gap });
}
const jobs = [];
for (const width of widths([390, 820])) for (const item of list) {
  if (!only.test(item.name) || (item.width && item.width !== width)) continue;
  for (const look of ['dawn', 'dusk']) jobs.push(() => check(item, look, width));
}
const mine = jobs.filter((_, i) => i % parts === part - 1);
await Promise.all(Array.from({ length: 3 }, async () => { for (let job = mine.shift(); job; job = mine.shift()) await job(); }));
await Promise.all(Object.values(engines).map((b) => b.close()));
await report(`webkit-${part}`, rows);
for (const r of rows) for (const m of r.mainToo) console.log(`${m} (${r.state} ${r.width} ${r.look})`);
console.log('Most different from Chromium: ' + rows.filter((r) => r.gap !== null).sort((a, b) => b.gap - a.gap).slice(0, 15).map((r) => `${r.state} ${r.width} ${r.look} ${r.gap}`).join('; '));
