import { expect, test } from './helpers/test';

test('public website pages and season sign-up fit without console errors', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const fits = () =>
    page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  for (const [path, heading] of [
    ['/', 'WMT 2027'],
    ['/about', 'About We Move Tomorrow'],
    ['/how-it-works', 'How it works'],
    ['/rules', 'Our rules'],
  ]) {
    await page.goto(path!);
    await expect(
      page.getByRole('heading', { level: 1, name: heading, exact: true }),
    ).toBeVisible();
    expect(await fits()).toBe(true);
  }
  await page.goto('/dev/join/2027');
  // LIFE-FIRST (Muheez, 25 Dec): what they want to change first, their details second.
  await expect(
    page.getByRole('heading', { name: 'What do you want to change in 2027?' }),
  ).toBeVisible();
  const help = page.getByRole('button', { name: /^About / });
  await expect(help).toHaveCount(0);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Choose at least one thing to work on.');
  await page.getByLabel('Study', { exact: true }).check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Save your place' })).toBeVisible();
  // UI audit findings 12 and 13: plain labels need no help; WhatsApp's helper text is always shown;
  // an empty form says what's missing under each field and focuses the first one.
  await expect(help).toHaveCount(0);
  await expect(page.getByText(/We add you to your family’s WhatsApp group/)).toBeVisible();
  // UI audit finding 4: Join's fields are at least 16px at every width (iPhone Safari zooms below that).
  for (const field of await page.locator('form input:not([type="checkbox"])').all()) {
    expect(await field.evaluate((node) => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(16);
  }
  await page.getByRole('button', { name: 'Save my place' }).click();
  await expect(page.getByText('Add your first name.')).toBeVisible();
  await expect(page.getByText('Add a WhatsApp number, like 0810 000 0000.')).toBeVisible();
  await expect(page.getByLabel('First name', { exact: true })).toBeFocused();
  await expect(page.getByLabel('First name', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('First name', { exact: true }).fill('Aisha');
  await page.getByLabel('WhatsApp number', { exact: true }).fill('0801 234 5678');
  await page.getByLabel('Email', { exact: true }).fill('aisha@example.test');
  await expect(page.getByText(/there’s an administrative fee of ₦5,000 a month to keep the platform and community running/)).toBeVisible();
  await page.getByRole('button', { name: 'Save my place' }).click();
  await expect(
    page.getByRole('heading', { name: 'Your place is saved' }),
  ).toBeVisible();
  expect(await fits()).toBe(true);
  expect(errors).toEqual([]);
});

test('a first-time visitor starts the offline cache when leaving the homepage', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'WMT 2027', exact: true })).toBeVisible();
  const registered = () => page.evaluate(async () => Boolean(await navigator.serviceWorker.getRegistration('/')));
  expect(await registered()).toBe(false);
  const nextPhoto = page.getByRole('region', { name: 'Nine people in your corner' });
  await expect(nextPhoto.locator('img')).toHaveCount(0);
  await nextPhoto.scrollIntoViewIfNeeded();
  await expect.poll(() => nextPhoto.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await page.evaluate(() => window.scrollTo(0, 0));

  await page.getByRole('link', { name: 'Sign in', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'As salaamu alaykum' })).toBeVisible();
  await expect.poll(registered).toBe(true);
});

test('homepage does not request offscreen scene images before scrolling', async ({ page }) => {
  const requested: string[] = [];
  page.on('request', request => requested.push(request.url()));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'WMT 2027', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Nine people in your corner' }).locator('img')).toHaveCount(0);
  expect(requested.filter(url => /\/img\/website\/(day|family|belt)-[12]x\.webp/.test(url))).toEqual([]);
  // HOME-DAY: the sample day is drawn, so it never waits for a photo.
  const day = page.getByRole('region', { name: 'Every day counts' });
  await day.scrollIntoViewIfNeeded();
  await expect(day.getByRole('img', { name: /4 of 5 tasks ticked, 80%/ })).toBeVisible();
  await expect(day.locator('img')).toHaveCount(0);
  const family = page.getByRole('region', { name: 'Nine people in your corner' });
  await family.scrollIntoViewIfNeeded();
  await expect.poll(() => family.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
});

test('first visit uses the light landing entry and can navigate to the member app', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'WMT 2027', exact: true })).toBeVisible();
  const loaded = await page.evaluate(() => performance.getEntriesByType('resource').map(r => r.name));
  expect(loaded.some(url => /\/assets\/App-[^/]+\.js/.test(url))).toBe(false);
  await page.getByRole('link', { name: 'Sign in', exact: true }).first().click();
  await expect(page).toHaveURL(/\/signin$/);
  await expect(page.getByRole('heading', { name: 'As salaamu alaykum' })).toBeVisible();
});

test('every public website page uses the shared dark header and footer', async ({ page }) => {
  for (const path of ['/', '/how-it-works', '/rules', '/about', '/contact', '/privacy', '/terms', '/missing-page', '/join/2027']) {
    await test.step(path, async () => {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      const header = page.locator('header');
      await expect(header.getByRole('link', { name: 'We Move Tomorrow home' })).toHaveAttribute('href', '/');
      const signIn = header.getByRole('link', { name: 'Sign in', exact: true });
      await expect(signIn).toHaveAttribute('href', '/signin');
      if (page.viewportSize()!.width < 720) {
        const menu = header.getByRole('button', { name: 'Menu' });
        await expect(menu).toBeVisible();
        const sign = (await signIn.boundingBox())!;
        expect((await menu.boundingBox())!.x - sign.x - sign.width).toBeLessThanOrEqual(16);
      } else {
        await expect(header.getByRole('navigation', { name: 'Website' })).toBeVisible();
      }
      const footer = page.locator('footer');
      await expect(footer.getByRole('link', { name: 'Help' })).toHaveAttribute('href', '/contact');
      await expect(footer.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
      await expect(footer.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
      expect(await footer.evaluate(el => el.getBoundingClientRect().bottom >= window.innerHeight - 1)).toBe(true);
      await expect(page.locator('main')).toHaveCSS('font-family', /Manrope/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
});

test('public audit: named belts, accessible terms, contact options and Join pricing', async ({ page }) => {
  for (const url of ['/', '/how-it-works']) {
    await page.goto(url);
    const belts = page.getByRole('list', { name: 'Belt progression' });
    await expect(belts.getByRole('listitem')).toHaveText(['White', 'Yellow', 'Green', 'Blue', 'Brown', 'Black']);
    await expect(page.locator('img[src*="/website/belt-"]')).toHaveCount(0);
  }
  await page.goto('/rules');
  const terms = page.getByRole('link', { name: 'Read the membership terms' });
  await expect(terms).toBeVisible();
  expect((await terms.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.getByRole('link', { name: 'Help', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Contact WMT' })).toBeVisible();
  await expect(page.getByText('Message us on WhatsApp', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /Message us on WhatsApp/ })).toHaveAttribute('href', 'https://wa.me/2348060811164');
  await expect(page.getByRole('link', { name: 'Email info@wemovetomorrow.com' })).toHaveAttribute('href', 'mailto:info@wemovetomorrow.com');
  await page.goto('/join/2027');
  // LIFE-FIRST: no price on the first step; the 10 days and the admin fee by Save my place.
  await expect(page.getByText(/₦5,000/)).toHaveCount(0);
  await page.getByLabel('Study', { exact: true }).check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByText(/Your first 10 days are to see if the WMT community is where you want to be/)).toBeVisible();
});
