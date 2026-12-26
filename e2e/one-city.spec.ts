import { expect, test } from '@playwright/test';

// Today and You carry their sky in a panel beside a second column. The page's own sky must then be off, all of it: the laptop
// sky's photo sits on ::after, and it showed a second city behind the list (the Auditor's walk of Friday's version, 23 Dec).
for (const look of ['dawn', 'dusk'] as const) {
  for (const path of ['/dev/today?at=14:30', '/dev/you']) {
    test(`one city on a laptop: ${path} in ${look}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== '1440', 'sets its own widths, once');
      await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
      await page.goto(path);
      test.skip((await page.locator('html').getAttribute('data-look')) !== look, 'this build has Looks off (VITE_LOOKS)');
      await expect(page.locator('[data-laptop] [data-sky-panel]').first()).toBeAttached();
      // The sample pages have no laptop menu, so their page is named as AppShell names it beside one.
      await page.evaluate(() => {
        const main = document.querySelector<HTMLElement>('[data-wmt-app-main]')!;
        main.id = 'main';
        main.dataset.besideMenu = '';
      });
      for (const width of [1024, 1280, 1311, 1312, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        const drawn = await page.evaluate(() => {
          const on = (el: Element, part: string) => { const c = getComputedStyle(el, part); return c.content !== 'none' && c.display !== 'none'; };
          const main = document.querySelector('#main')!;
          return { panel: on(main.querySelector('[data-sky-panel]')!, '::before'), page: on(main, '::after') };
        });
        expect(drawn, `${width}`).toEqual({ panel: !drawn.page, page: !drawn.panel });
      }
    });
  }
}

test('Join at 200% text: "Your place is saved" is on the screen after "Save my place"', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== '390', 'a phone, once');
  await page.route('**/rest/v1/rpc/season_open', (route) => route.fulfill({ json: true }));
  await page.goto('/dev/join/2027');
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await page.getByRole('checkbox', { name: 'Study' }).check({ force: true });
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('First name').fill('Amina');
  await page.getByLabel('WhatsApp number').fill('0801 234 5678');
  await page.getByLabel('Email').fill('amina@example.test');
  await page.getByRole('button', { name: 'Save my place' }).click();
  const saved = page.getByRole('heading', { level: 1, name: 'Your place is saved' });
  await expect(saved).toBeInViewport({ ratio: 1 });
  await expect(saved).toBeFocused();
});

test('Join on a short screen: each step opens at its heading, going on and going back', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== '390', 'a phone, once');
  await page.setViewportSize({ width: 390, height: 500 }); // what's left above the keyboard
  await page.route('**/rest/v1/rpc/season_open', (route) => route.fulfill({ json: true }));
  await page.goto('/dev/join/2027');
  // LIFE-FIRST: the choices first, the details second.
  await page.getByRole('checkbox', { name: 'Study' }).check({ force: true });
  await page.getByRole('button', { name: 'Continue' }).click();
  const second = page.getByRole('heading', { level: 1, name: 'Save your place' });
  await expect(second).toBeInViewport({ ratio: 1 });
  await expect(second).toBeFocused();
  await page.waitForTimeout(600); // as a person would: a quicker second tap on the same spot is ignored (lib/secondTap.ts)
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  const first = page.getByRole('heading', { level: 1, name: 'What do you want to change in 2027?' });
  await expect(first).toBeInViewport({ ratio: 1 });
  await expect(first).toBeFocused();
  // Back keeps what was chosen.
  await expect(page.getByRole('checkbox', { name: 'Study' })).toBeChecked();
});
