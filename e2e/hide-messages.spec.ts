import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
async function noViolations(page: Page, name: string) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ html: string }> }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id + ' ' + v.nodes[0]?.html.slice(0, 160)));
  expect(violations, name).toEqual([]);
}

// HIDE: an admin hides a post, a comment or a family message, undoes it, and what its author sees.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`HIDE: posts, comments, the family chat and the queue in ${look}`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await page.addInitScript((l) => localStorage.setItem('wmt.look', l), look);
    const seen = async (name: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name).toBe(true);
      const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main button, [data-wmt-app-main] button, [role=dialog] button')]
        .filter((b) => /Hide|Undo|Options|Report|Keep|Show/.test(b.getAttribute('aria-label') ?? b.textContent ?? '')).map((b) => b.getBoundingClientRect())
        .filter((r) => r.width > 0 && (r.width < 44 || r.height < 44)).length);
      expect(small, name + ': tap targets').toBe(0);
      await noViolations(page, name);
      if (process.env.HIDE_SHOTS) await page.screenshot({ path: `${process.env.HIDE_SHOTS}/${name}-${look}-${testInfo.project.name}.png` });
    };
    const dialog = page.getByRole('dialog');

    await page.goto('/dev/community?admin');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await page.getByRole('button', { name: 'More options' }).first().click();
    await seen('post-menu');
    await page.getByRole('button', { name: 'Hide post' }).click();
    await seen('post-ask');
    await dialog.getByRole('button', { name: 'Hide post' }).click();
    await expect(page.getByText('Post hidden.')).toBeVisible();
    await seen('post-undo');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Post hidden.')).toHaveCount(0);

    await page.goto('/dev/community/post?admin');
    await page.getByRole('button', { name: 'Hide Aisha’s comment' }).scrollIntoViewIfNeeded();
    await seen('comment-hide');
    await page.getByRole('button', { name: 'Hide Aisha’s comment' }).click();
    await dialog.getByRole('button', { name: 'Hide comment' }).click();
    await page.getByRole('button', { name: 'Undo' }).scrollIntoViewIfNeeded();
    await seen('comment-undo');

    await page.goto('/dev/community?hidden');
    await expect(page.getByText('An admin has hidden this. Other members can’t see it.')).toBeVisible();
    await seen('author-post');
    await page.goto('/dev/community/post?hidden');
    await page.getByText('My reply to it is still here.').scrollIntoViewIfNeeded();
    await expect(page.getByText('This comment was hidden.')).toBeVisible();
    await seen('author-comment');

    await page.goto('/dev/family?hidden');
    const options = page.getByRole('button', { name: /^Options for/ }).last();
    await page.getByText('An admin has hidden this. Other members can’t see it.').scrollIntoViewIfNeeded();
    await seen('family-chat');
    await options.click();
    await seen('family-menu');
    await page.getByRole('button', { name: 'Report message' }).click();
    await seen('family-report');

    await page.goto('/dev/community/moderation?family&list');
    await expect(page.getByRole('heading', { name: 'Hidden in the last 30 days' })).toBeVisible();
    await seen('queue');
  });
}
