import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// D-16: a brand-new member's first day previews tomorrow instead of a bare 0% (sample data, no sign-in).
test('Today on a first day: welcome, tomorrow’s plan, city prompt and family promise', async ({ page }, testInfo) => {
  const seen = watch(page);
  // SALAH-LOC (Claude 4, 19 Dec): the preview's sample user has no saved location, so it's never asked for (it was a
  // 400 on CI's local Supabase, which broke later checks for console errors).
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/prayer_locations')) asked.push(r.url()); });
  await page.goto('/dev/today?new&nocity&at=12:00'); // noon: after 11pm the sample day is locked
  await expect(page.getByRole('heading', { name: 'Welcome, Muheez. You start tomorrow.' })).toBeVisible();
  await expect(page.getByText('actions tomorrow')).toBeVisible();
  // The welcome comes before her buddy and the plan, and in the first screenful.
  await expect(page.getByRole('button', { name: /^Watch how a day works/ })).toBeInViewport({ ratio: 0.9 });
  // Its main button is the filled one, with its words on one line.
  const plan = page.getByRole('button', { name: "See tomorrow's plan" });
  expect(await plan.evaluate((el) => {
    const words = document.createRange();
    words.selectNodeContents(el);
    return new Set([...words.getClientRects()].map((r) => Math.round(r.top))).size;
  })).toBe(1);
  const ink = (name: string | RegExp) => page.getByRole('button', { name }).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await ink("See tomorrow's plan")).not.toBe(await ink(/^Watch how a day works/));
  // TODAY-BACK: the whole plan, as before; the button takes her to it.
  const actions = page.getByRole('list', { name: "Tomorrow's actions" }).getByRole('listitem');
  await expect(actions).toHaveCount(8);
  await plan.click();
  await expect(actions).toHaveCount(8);
  // SALAH-LOC: the prompt offers "Use my location", or a city.
  await expect(page.getByText('See prayer times on your day')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use my location' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Or add your city/ })).toBeVisible();
  expect(asked).toEqual([]);
  await expect(page.getByText(/You'll be placed within 24 hours/)).toBeVisible();
  await expect(page.getByText(/start(s)? tomorrow/)).toHaveCount(1);
  await checkScreen(page, testInfo, seen, 'today-first-day', 'Today');
});
