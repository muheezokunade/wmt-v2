import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from './helpers/test';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

// ANON-COMMENTS: whether a comment goes with a name is clear before it's sent, and it all fits over the keyboard.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`ANON-COMMENTS: the switch by the comment box in ${look}`, async ({ page }) => {
    await page.addInitScript((l) => localStorage.setItem('wmt.look', l), look);
    await page.goto('/dev/community/post');
    const choice = page.getByRole('switch', { name: 'Comment without my name' });
    await expect(choice).toBeChecked(); // A rant.
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const size = (await choice.boundingBox())!;
    expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44);
    await choice.focus();
    await page.keyboard.press('Space');
    await expect(choice).not.toBeChecked();

    await page.goto('/dev/community/post?kind=wins');
    await expect(choice).not.toBeChecked();
    await page.getByText('Comment without my name').click();
    await expect(choice).toBeChecked();
    await page.evaluate(axe);
    const wrong = await page.evaluate(async () =>
      (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id));
    expect(wrong).toEqual([]);

    await page.goto('/dev/community/post?family');
    await expect(choice).toHaveAccessibleDescription('Your family may still guess who it is.');

    await page.goto('/dev/community/post?own');
    await expect(page.getByText('This is your anonymous post, so your comments here don’t show your name.')).toBeVisible();
    await expect(choice).toHaveCount(0);
  });
}

test('ANON-COMMENTS: at 320 with the keyboard up, the switch, the box and Send are all there, and the last comment can be read', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 300 });
  await page.goto('/dev/community/post');
  await page.getByRole('button', { name: 'Reply to Aisha' }).click();
  await page.getByRole('textbox', { name: 'Reply to Aisha' }).fill('I pray right after my lunch break, and it helped me a lot.');
  for (const part of [page.getByRole('switch', { name: 'Comment without my name' }), page.getByRole('textbox'), page.getByRole('button', { name: 'Send' })])
    await expect(part).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Scrolled to the end, the last comment stands clear above the row.
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const last = (await page.getByText('What about blocking ten minutes in your calendar?').boundingBox())!;
  const row = (await page.locator('form').filter({ has: page.getByRole('switch') }).boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(row.y);
});
