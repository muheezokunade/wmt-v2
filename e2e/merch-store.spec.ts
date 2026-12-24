import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

/** `alone`: an admin preview, which stands without the app's own <main>. */
async function noAxeFailures(page: Page, name: string, alone = false) {
  await page.evaluate(axe);
  expect(await page.evaluate(async (rules) => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({ rules }))
    .violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`), alone ? { region: { enabled: false }, 'landmark-one-main': { enabled: false } } : {}), name).toEqual([]);
}
async function fillBag(page: Page, query = '') {
  await page.goto('/dev/store/sample-tote' + query);
  await page.getByText('Ivory', { exact: true }).click();
  await page.getByRole('button', { name: 'Add to bag' }).click();
  await page.getByRole('link', { name: 'Go to your bag' }).click();
}

// G-05b, made-up products and no server: every state at 390, 820 and 1440, in Plain, Dawn and Dusk.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`G-05b: merch store screens in ${look}`, async ({ page }, testInfo) => {
    test.slow();
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    const check = async (name: string, heading: string, axe = true) => {
      await checkScreen(page, testInfo, seen, `store-${name}-${look}`, heading);
      if (axe) await noAxeFailures(page, name);
    };
    await page.goto('/dev/store');
    await expect(page.getByRole('heading', { name: 'Coming soon' })).toBeVisible();
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await check('home', 'WMT Store');

    await page.getByRole('link', { name: /Sample tee/ }).click();
    await expect(page.getByText('10% of the price supports Educate an Orphan.')).toBeVisible();
    await page.getByRole('button', { name: 'Add to bag' }).click();
    await expect(page.getByRole('alert')).toHaveText('Choose yours first.');
    await page.getByText('Charcoal', { exact: true }).click();
    await expect(page.getByRole('radio', { name: /^M/ })).toBeDisabled();
    await page.getByText('L', { exact: true }).click();
    await page.getByRole('button', { name: 'Add to bag' }).click();
    await check('product', 'Sample tee');

    await page.goto('/dev/store/sample-set');
    await expect(page.getByRole('heading', { level: 2 })).toHaveCount(2);
    await check('bundle', 'Sample tote and tee set');
    await page.goto('/dev/store/sample-tumbler');
    await expect(page.getByText(/You can pick yours then/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add to bag' })).toHaveCount(0);
    await check('drop', 'Sample tumbler');

    await page.goto('/dev/store/bag');
    await page.getByText('Delivery in Lagos').click();
    await page.getByRole('button', { name: 'Pay with Paystack' }).click();
    await expect(page.getByText('Add your name.')).toBeVisible();
    await expect(page.getByLabel('Your name')).toBeFocused();
    await check('bag', 'Your bag');
    await page.goto('/dev/store/order/SAMPLE-SENT');
    // Its buyer is picking it up, so nothing is on its way (N-126).
    await expect(page.getByRole('heading', { name: 'It’s ready to collect' })).toBeVisible();
    await check('order', 'It’s ready to collect');

    await page.goto('/dev/you/store-admin');
    await expect(page.getByRole('region', { name: 'Order SAMPLE-SENT' }).getByRole('button', { name: 'Mark as collected' })).toBeVisible();
    // N-125: an amount never leaves its card.
    expect(await page.locator('dl > div').evaluateAll((cards) => cards.filter((c) => c.scrollWidth > c.clientWidth).length)).toBe(0);
    await page.getByRole('button', { name: /^Sample tee Graphic/ }).click();
    await expect(page.getByRole('form', { name: 'Change Sample tee' })).toBeVisible();
    await check('admin', 'Merch store', false);
    await noAxeFailures(page, 'admin', true);
  });
}

test('G-05b: buy something, from the shelf to the receipt', async ({ page }) => {
  const seen = watch(page);
  await fillBag(page);
  await page.getByRole('button', { name: 'One more Sample tote' }).click();
  await expect(page.getByText('₦16,000').first()).toBeVisible();
  await page.getByRole('button', { name: 'One more Sample tote' }).click();
  await page.getByRole('button', { name: 'One more Sample tote' }).click();
  await expect(page.getByText('Only 3 left.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pay with Paystack' })).toBeDisabled();
  await page.getByRole('button', { name: 'One fewer Sample tote' }).click();
  await page.getByText('Delivery in Lagos').click();
  await expect(page.getByText('₦27,000')).toBeVisible();
  await page.getByLabel('Your name').fill('Sample Buyer');
  await page.getByLabel('Email, for your receipt').fill('buyer@example.test');
  await page.getByLabel('Phone').fill('0800 000 0000');
  await page.getByLabel('Address', { exact: true }).fill('5 Sample Street, Ikeja');
  await page.getByRole('button', { name: 'Pay with Paystack' }).click();
  await expect(page.getByRole('heading', { name: 'Thank you, it’s paid' })).toBeVisible();
  expect(page.url()).toContain('/order/SAMPLE-PAID');
  // Anyone with the link can open a receipt, so nothing on it says who bought it or where they live.
  await expect(page.locator('#main')).not.toContainText(/Sample Buyer|example\.test|Sample Street|0800/);
  await page.goto('/dev/store/bag');
  await expect(page.getByRole('heading', { name: 'Your bag is empty' })).toBeVisible();
  expect(seen.pageErrors).toEqual([]);
});

test('G-05b: refused or closed, nothing is lost; shut or offline, it says so', async ({ page }) => {
  for (const [state, says] of [['refuse', /just sold out\. Nothing was charged/], ['shut', /Nothing was charged, and your bag is still here/]] as const) {
    await page.goto('/dev/store');
    await page.evaluate(() => localStorage.removeItem('wmt.store.bag'));
    await fillBag(page, '?' + state);
    await page.getByLabel('Your name').fill('Sample Buyer');
    await page.getByLabel('Email, for your receipt').fill('buyer@example.test');
    await page.getByLabel('Phone').fill('0800 000 0000');
    await page.getByRole('button', { name: 'Pay with Paystack' }).click();
    await expect(page.getByRole('alert')).toHaveText(says);
    await expect(page.getByText('Sample tote', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Your name')).toHaveValue('Sample Buyer');
  }
  await page.goto('/dev/store?closed');
  await expect(page.getByRole('heading', { name: 'The store isn’t open yet' })).toBeVisible();
  // Sign-ups are closed here too: their date is said as theirs, never on a button under the store's own words.
  await expect(page.locator('main').getByText(/^Sign-ups for WMT 2027 open (on 29 December|very soon)\.$/)).toBeVisible();
  await expect(page.locator('main').getByRole('link')).toHaveText(['Back to home']);
  await page.goto('/dev/store?offline');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await page.goto('/dev/store/order/NOT-AN-ORDER');
  await expect(page.getByRole('heading', { name: 'We can’t find that order' })).toBeVisible();
});

test('G-05b: the real store is shut until the database has it', async ({ page }) => {
  await page.goto('/store');
  await expect(page.getByRole('heading', { name: /The store isn’t open yet|We couldn’t load the store/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Bag/ })).toHaveCount(0);
});
