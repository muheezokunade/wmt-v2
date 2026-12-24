/** Every state in states.mjs: Plain against main (looks off, and on with Plain chosen), then Dawn and Dusk for contrast, width and errors. */
import { changedOnPurpose, plainOk } from '../changed-on-purpose.mjs';
import { areas } from './states.mjs';
import { axe, blind, diff, launch, open, origins, painted, report, save, shoot, sideways, widths } from './harness.mjs';

const filter = new RegExp(process.env.LOOKS_ROUTE_FILTER ?? '');
const browser = await launch();
const rows = [];

/** Reads the whole page for contrast, a window at a time. */
async function contrast(page) {
  const problems = [];
  let read = 0;
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const step = await page.evaluate(() => innerHeight * 0.7);
  let stops = 0;
  for (let y = 0; y < height; y += step) {
    stops += 1;
    await page.evaluate((top) => window.scrollTo(0, top), y);
    const result = await painted(page);
    read += result.read;
    for (const low of result.low) if (!problems.includes('painted contrast ' + low)) problems.push('painted contrast ' + low);
  }
  // Per stop: a longer page is read at more of them, and the header and tab bar count again at each.
  return { read: read / stops, problems };
}

async function state(area, name, pathname, { steps, ...options }, width) {
  const label = `${area}: ${name}`;
  const onPurpose = changedOnPurpose('states', label, undefined, undefined, width);
  const file = `${width}-${area}-${name}`.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  const capture = async (origin, look, read) => {
    const { ctx, page, errors } = await open(browser, { origin, pathname, look, width, ...options });
    try {
      if (steps) await steps(page);
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
      await page.evaluate(() => window.scrollTo(0, 0));
      const image = await shoot(page);
      const shown = await page.locator('html').getAttribute('data-look');
      return { image, shown, errors, over: await sideways(page), axe: read ? await axe(page) : [], ink: read ? await contrast(page) : null };
    } finally { await ctx.close(); }
  };
  let main;
  try {
    main = await capture(origins.main, 'plain', true);
    await save(file + '-main', main.image);
  } catch (error) {
    rows.push({ state: label, width, look: 'main', problems: ['could not reach this state: ' + error.message.split('\n')[0]] });
    return;
  }
  let before = main.ink.read; // how much text there is to read; a Plain changed on purpose is the new measure
  for (const [look, origin, choice] of [['plain (off)', origins.off, 'dusk'], ['plain', origins.on, 'plain'], ['dawn', origins.on, 'dawn'], ['dusk', origins.on, 'dusk']]) {
    const problems = [];
    let read = 0;
    try {
      const plain = look.startsWith('plain');
      const got = await capture(origin, choice, !plain || onPurpose);
      await save(`${file}-${look === 'plain (off)' ? 'off' : look}`, got.image);
      if (got.shown !== (plain ? 'plain' : look)) problems.push(`showed ${got.shown}`);
      if (plain) {
        const changed = await diff(main.image, got.image);
        if (onPurpose) {
          if (!plainOk(changed.changed, true)) problems.push('listed as changed on purpose, but identical to main');
        } else if (!plainOk(changed.changed, false)) {
          const again = await diff(main.image, (await capture(origins.main, 'plain', false)).image);
          problems.push(`not identical to main: ${changed.changed} pixels, ${changed.note}; main against itself ${again.changed}`);
        }
      }
      // Read for contrast and width: Dawn and Dusk, and a Plain that's new.
      if (got.ink) {
        read = got.ink.read;
        if (plain) before = read;
        problems.push(...got.axe.map((a) => 'axe ' + a), ...got.ink.problems, ...blind(Math.round(read), Math.round(before)));
        if (got.over > main.over) problems.push(`${got.over}px wider than the screen (main ${main.over})`);
      }
      for (const error of got.errors) if (!main.errors.includes(error)) problems.push('page error ' + error);
    } catch (error) { problems.push('could not reach this state: ' + error.message.split('\n')[0]); }
    rows.push({ state: label, width, look, problems, read: Math.round(read), main: { axe: main.axe.length, painted: main.ink.problems.length, over: main.over } });
  }
}

try {
  const jobs = [];
  for (const width of widths()) for (const [area, list] of Object.entries(areas)) for (const [name, pathname, options] of list) {
    if (filter.test(`${area}: ${name}`)) jobs.push(() => state(area, name, pathname, options, width));
  }
  await Promise.all(Array.from({ length: Number(process.env.LOOKS_WORKERS ?? 3) }, async () => { for (let job = jobs.shift(); job; job = jobs.shift()) await job(); }));
} finally { await browser.close(); }
await report('states', rows);
