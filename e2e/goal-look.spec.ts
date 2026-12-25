import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

// GOAL-LOOK (#27, Reviewer 20 Dec): Add and Edit goal in the look's colours, sample data and no sign-in, in each look.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`GOAL-LOOK: Add and Edit goal in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.clock.setFixedTime(new Date(2026, 11, 22, 10, 0));
    await page.goto('/dev/goals/new');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    await expect(page.getByRole('radiogroup', { name: 'Part of life' }).getByRole('radio')).toHaveCount(4);
    await expect(page.getByRole('button', { name: 'Save goal' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `goal-new-${look}`, 'New goal');
    await noAxeFailures(page, 'new goal');
    // GOAL-TIME: an action is added on its own page: How often, Time (optional) and MUST are rows;
    // More opens how much and what a tick counts as.
    await page.getByRole('button', { name: 'Add an action' }).click();
    await expect(page.getByRole('heading', { name: 'Add an action' })).toBeFocused();
    await expect(page.getByRole('button', { name: /^Time \(optional\)/ })).toBeVisible();
    await checkScreen(page, testInfo, seen, `goal-action-page-${look}`, 'Add an action');
    await noAxeFailures(page, 'add an action');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'One tick counts as' })).toBeVisible();
    await noAxeFailures(page, 'add an action, more');
    await page.getByPlaceholder(/Read 2 pages/).fill('Read 2 pages of Qur\'an');
    await page.getByRole('button', { name: 'Add this action' }).click();
    await expect(page.getByText('Added to your goal.')).toBeVisible();
    await checkScreen(page, testInfo, seen, `goal-new-added-${look}`, 'New goal');
    await noAxeFailures(page, 'new goal, one action added');

    await page.goto('/dev/goals/g1/edit');
    await expect(page.getByText(/^This goal is set for December\. You can change it for January from noon on Thu 31 Dec\./)).toBeInViewport();
    await expect(page.getByRole('radio')).toHaveCount(0);
    await checkScreen(page, testInfo, seen, `goal-edit-${look}`, 'Edit goal');
    await noAxeFailures(page, 'edit goal');
    await page.getByRole('button', { name: 'Goal options' }).click();
    await expect(page.getByRole('dialog', { name: 'Goal options' }).getByRole('button', { name: 'Delete goal' })).toBeVisible();
  });
}

// Reviewer's four fixes on #615 (20 Dec), measured in the browser at 360 and 390 wide.
for (const width of [360, 390]) {
  test.describe(`GOAL-LOOK fixes at ${width}`, () => {
    test.use({ viewport: { width, height: 800 } });

    test('GOAL-LOOK-R1: the target is a field between its two buttons (UX Auditor M-34, in place of the 44px number)', async ({ page }) => {
      await page.goto('/dev/goals/new');
      await page.getByRole('button', { name: /^Target this month/ }).click(); // GOAL-TIME: the target is in its sheet
      const at = async (role: 'button' | 'textbox', name: string) => (await page.getByRole(role, { name }).boundingBox())!;
      const [less, number, more, unit] = [await at('button', 'Lower the target'), await at('textbox', 'Target number'), await at('button', 'Raise the target'), await at('textbox', 'What are you counting?')];
      for (const box of [less, number, more, unit]) expect(box.height).toBeGreaterThanOrEqual(44);
      expect(number.x - (less.x + less.width)).toBeLessThanOrEqual(12);
      expect(more.x - (number.x + number.width)).toBeLessThanOrEqual(12);
      expect(unit.width).toBeGreaterThan(280);
      // It looks like the other fields: a border all the way round.
      const border = (el: Element) => { const c = getComputedStyle(el); return [c.borderTopWidth, c.borderLeftWidth, c.borderTopStyle].join(' '); };
      expect(await page.getByRole('textbox', { name: 'Target number' }).evaluate(border)).toBe('1px 1px solid');
    });

    test('GOAL-LOOK-R2: all four pillar labels show in full', async ({ page }) => {
      await page.goto('/dev/goals/new');
      const radios = page.getByRole('radiogroup', { name: 'Part of life' }).getByRole('radio');
      await expect(radios).toHaveCount(4);
      const cut = await radios.evaluateAll((els) => els.flatMap((el) => {
        const label = el.querySelector('span:last-child')!;
        const box = el.getBoundingClientRect();
        const text = label.getBoundingClientRect();
        const clipped = label.scrollWidth > label.clientWidth + 1 || text.left < box.left - 1 || text.right > box.right + 1;
        return clipped ? [label.textContent] : [];
      }));
      expect(cut).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });

    // The fields size to what they show: at 360 the goal's placeholder itself wraps to two lines, so the
    // one-line check uses a short goal. Before the fix both fields were 96px tall whatever they held.
    test('GOAL-LOOK-R3: the goal is one line tall for a short goal, and grows with its words', async ({ page }) => {
      await page.goto('/dev/goals/new');
      const goal = page.getByRole('textbox', { name: 'What do you want to achieve?' });
      await expect(goal).toBeVisible();
      // GOAL-TIME: Why it matters is a row now, opening its own sheet.
      await expect(page.getByRole('button', { name: /^Why it matters \(optional\)/ })).toBeVisible();
      await goal.fill('Read Quran daily');
      expect((await goal.boundingBox())!.height).toBeLessThan(56);
      await goal.fill('Pray all five prayers on time every day this month, with the sunnah prayers too');
      expect((await goal.boundingBox())!.height).toBeGreaterThan(56);
    });

    test('GOAL-LOOK-R4: "Add an action" has its icon and a gap, and nothing hides behind Save', async ({ page }) => {
      await page.goto('/dev/goals/new');
      const add = page.getByRole('button', { name: /^Add (an|another) action$/ });
      const gap = await add.evaluate((el) => {
        const icon = el.querySelector('svg');
        const text = el.querySelector('span');
        if (!icon || !text) return -1;
        return text.getBoundingClientRect().left - icon.getBoundingClientRect().right;
      });
      expect(gap).toBeGreaterThanOrEqual(6);

      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.mouse.move(width / 2, 400);
      await page.mouse.wheel(0, 5000);
      const saveTop = (await page.getByRole('button', { name: 'Save goal' }).boundingBox())!.y - 12;
      const card = (await page.getByText(/^This goal starts/).locator('xpath=ancestor::div[1]').boundingBox())!;
      expect(card.y + card.height).toBeLessThanOrEqual(saveTop);
    });
  });
}

test('UX-GOALS: the goal’s box fits its words again once our font has loaded, and when the screen narrows', async ({ page }) => {
  // Our font arrives late: the words are first set, and measured, in the phone's own.
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/*.woff2*', async (route) => {
    if (route.request().resourceType() === 'font') await held;
    await route.continue();
  });
  await page.goto('/dev/goals/new', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /^Why it matters/ }).click(); // GOAL-TIME: in its own sheet
  const why = page.getByRole('textbox', { name: /What would reaching this goal mean/ });
  await why.fill('Finish memorising with tajwid and revise every page with my teacher before Ramadan begins, in shaa Allaah. '.repeat(4));
  const fits = () => why.evaluate((el) => {
    const shown = el.getBoundingClientRect().height;
    const probe = el.cloneNode() as HTMLTextAreaElement;
    probe.value = (el as HTMLTextAreaElement).value;
    probe.style.cssText = `width:${el.offsetWidth}px;height:0;min-height:0;position:absolute;field-sizing:fixed`;
    el.after(probe);
    const needed = probe.scrollHeight;
    probe.remove();
    return Math.abs(shown - needed) <= 1;
  });
  expect(await fits()).toBe(true);
  // The late font is wider or narrower than the phone's own; make sure the lines really change.
  await page.addStyleTag({ content: 'textarea { letter-spacing: .5px; }' });
  release();
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(fits).toBe(true);
  await page.setViewportSize({ width: 320, height: 844 });
  await expect.poll(fits).toBe(true);
});

// BIG-NUMBERS (#830, 23 Dec): the longest numbers a goal can have are whole on a narrow phone, also at 200% text.
for (const [width, text] of [[360, 100], [360, 200], [390, 100]] as const) {
  test(`BIG-NUMBERS: 100,000,000 and 1,000,000 at ${width} wide and ${text}% text`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    const whole = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect(await page.locator('input').evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.id))).toEqual([]);
    };
    await page.addInitScript((size) => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${size}%`; }), text);
    await page.goto('/dev/goals?big');
    await expect(page.getByText('31,000,000 of 100,000,000 naira saved')).toBeVisible();
    await whole();
    await page.goto('/dev/goals/new');
    // GOAL-TIME: the tick is on the action's page, and the target in its own sheet.
    await page.getByRole('button', { name: 'Add an action' }).click();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    const tick = page.getByRole('textbox', { name: 'One tick counts as' });
    await tick.fill('1000000');
    await tick.blur();
    await expect(tick).toHaveValue('1,000,000');
    await expect(page.getByText(/^Up to/)).toHaveCount(0);
    await whole();
    await page.getByRole('button', { name: 'Back to the goal' }).click();
    await page.locator('#goal-target').click();
    const target = page.getByRole('textbox', { name: 'Target number' });
    await target.pressSequentially('100000000');
    await expect(target).toHaveValue('100,000,000');
    await whole();
    // One digit more: it stays as typed, and the line is right under it.
    await target.press('End');
    await target.pressSequentially('0');
    const line = page.getByText('Up to 100,000,000');
    await expect(line).toBeVisible();
    const [field, said] = [(await target.boundingBox())!, (await line.boundingBox())!];
    expect(said.y - (field.y + field.height)).toBeLessThan(16);
    expect(said.x + said.width).toBeLessThanOrEqual(width);
  });
}

// TICK-FIELD (#830, 24 Dec, found by the UX Auditor): a wrong number in an action that was closed.
test('TICK-FIELD: putting a wrong number right leaves its field open, with the cursor in it', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/dev/goals/new');
  await page.locator('#goal-title').fill('Save for Hajj');
  await page.locator('#goal-target').click();
  await page.getByRole('textbox', { name: 'Target number' }).fill('100000');
  await page.locator('#target-unit').fill('naira');
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  await page.waitForTimeout(600); // as a person would: "Add an action" is where Done was, and a quicker second tap there is ignored (lib/secondTap.ts)
  // GOAL-TIME: the action's page keeps a wrong number when she goes back, and Save opens the page on it again.
  await page.getByRole('button', { name: 'Add an action' }).click();
  await page.locator('#action-title').fill('Save a little');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  const tick = page.getByRole('textbox', { name: 'One tick counts as' });
  await tick.fill('10000000');
  await page.getByRole('button', { name: 'Back to the goal' }).click();
  await expect(tick).toHaveCount(0);
  await page.getByRole('button', { name: 'Save goal' }).click();
  await expect(tick).toBeFocused();
  await tick.click();
  await tick.press('End');
  await tick.press('Backspace'); // 1,000,000: allowed, and on the way to 10,000
  await expect(tick).toBeFocused();
  await tick.press('Backspace');
  await tick.press('Backspace');
  await expect(tick).toHaveValue('10,000');
  await page.getByRole('button', { name: 'More', exact: true }).click(); // and it can still be closed
  await expect(tick).toHaveCount(0);
});

// A refused Save takes them to the first wrong field, clear of the Save bar, also in an action that's already open.
for (const [width, height, text] of [[390, 844, 100], [360, 640, 100], [360, 640, 200]] as const) {
  test(`REFUSED-SAVE: the wrong field is on screen with the cursor in it, ${width} by ${height} at ${text}% text`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript((size) => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${size}%`; }), text);
    await page.goto('/dev/goals/new');
    const save = page.getByRole('button', { name: 'Save goal' });
    const here = async (field: ReturnType<typeof page.locator>) => {
      await save.click();
      await expect(field).toBeFocused();
      // On the goal, clear of the Save bar; on an action's page (which has no bar), on screen.
      await expect.poll(async () => {
        const saveBar = page.locator('[data-save-bar]');
        const [box, bar] = [await field.boundingBox(), (await saveBar.count()) ? await saveBar.boundingBox() : null];
        return box!.y >= 0 && box!.y + box!.height <= (bar ? bar.y : height);
      }).toBe(true);
    };
    // GOAL-TIME: a target that can't be used can't leave its sheet, so the target row is what Save takes them to.
    const tick = page.getByRole('textbox', { name: 'One tick counts as' });
    await here(page.locator('#goal-title'));
    await page.locator('#goal-title').fill('Save for Hajj');
    await here(page.locator('#goal-target'));
    await page.locator('#goal-target').click();
    await page.getByRole('textbox', { name: 'Target number' }).fill('100000');
    await page.locator('#target-unit').fill('naira');
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
    await page.waitForTimeout(600); // as a person would: Save is where Done was, and a quicker second tap there is ignored (lib/secondTap.ts)
    // GOAL-TIME: with no action yet, Save takes them to "Add an action".
    await here(page.locator('#goal-add-action'));
    await page.locator('#goal-add-action').click();
    await page.locator('#action-title').fill('Save a little');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await tick.fill('1000001');
    await page.getByRole('button', { name: 'Back to the goal' }).click();
    await here(tick); // Save opens the action's page on it
    await tick.fill('');
    await page.locator('#action-title').fill('');
    await page.getByRole('button', { name: 'Back to the goal' }).click();
    await here(page.locator('#action-title'));
  });
}
