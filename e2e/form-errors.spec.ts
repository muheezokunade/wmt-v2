import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { hasMember, signIn } from './support';

// UX-SYSTEM, N-08 (UX audit, 22 Dec): these forms answered a mistake with the browser's own grey bubble.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const faults = async (page: Page) => {
  await page.evaluate(axe);
  return page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({
    rules: { 'target-size': { enabled: false } },
  })).violations.map((v) => v.id));
};

test('N-08: Sign in says what is wrong with an email, under it', async ({ page }) => {
  await page.goto('/signin');
  const email = page.getByLabel('Email', { exact: true });
  const send = page.getByRole('button', { name: 'Send me a code' });
  await send.click();
  await expect(email).toHaveAccessibleDescription('Enter your email address.');
  // Typed, not pasted: the first letter after an error counts too.
  await email.pressSequentially('amina.example.test');
  await expect(email).toHaveValue('amina.example.test');
  await expect(page.getByText('Enter your email address.')).toHaveCount(0);
  await send.click();
  await expect(page.getByText("That doesn't look like an email address. Check it and try again.")).toBeVisible();
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  expect(await faults(page)).toEqual([]);
});

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`N-08: a transaction says what is wrong under the field, in ${look}`, async ({ page }) => {
    test.skip(!hasMember(), 'needs the test member');
    await signIn(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/grow/money/new');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const amount = page.locator('input[name="amount"]');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(amount).toHaveAccessibleDescription('Fill this in.');
    await expect(amount).toBeFocused();
    expect(await faults(page)).toEqual([]);

    await amount.fill('1,500');
    await expect(page.getByText('Fill this in.')).toHaveCount(0);
    await expect(amount).toHaveValue('1,500');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}
