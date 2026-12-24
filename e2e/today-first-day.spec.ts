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
  // OLD-WELCOME (Muheez's choice): the old card right under the dial, in the first screenful.
  const welcome = page.getByRole('region', { name: 'Next step' });
  await expect(welcome.getByText(/^Welcome, Muheez\. Your first day starts tomorrow/)).toBeVisible();
  await expect(page.getByText('actions tomorrow')).toBeVisible();
  await expect(welcome).toBeInViewport({ ratio: 0.9 });
  const plan = welcome.getByRole('button', { name: "See tomorrow's plan" });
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
  await expect(page.getByText(/Your family is coming within 24 hours/)).toBeVisible();
  await expect(page.getByText(/start(s)? tomorrow/)).toHaveCount(1);
  await checkScreen(page, testInfo, seen, 'today-first-day', 'Today');
});
