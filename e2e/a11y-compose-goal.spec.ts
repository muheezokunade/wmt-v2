import { expect, test } from '@playwright/test';

// Reviewer on #27 (20 Dec, a11y-compose-goal): the photo button's focus ring and the chosen pillar in high contrast.
test('A11Y-COMPOSE-3: "Add a photo" shows the focus ring all the way round its button', async ({ page }) => {
  await page.goto('/dev/community/new');
  const photo = page.getByLabel('Add photos', { exact: true });
  await expect(photo).toBeAttached();
  // The ring is read from the element that draws the control: the label round the hidden field.
  expect(await photo.evaluate((el) => el.closest('label') !== null)).toBe(true);
  for (let i = 0; i < 30 && !(await photo.evaluate((el) => el === document.activeElement)); i += 1) await page.keyboard.press('Tab');
  await expect(photo).toBeFocused();
  const ring = await photo.evaluate((el) => {
    const label = el.closest('label')!;
    const c = getComputedStyle(label);
    const box = label.getBoundingClientRect();
    return { style: c.outlineStyle, width: parseFloat(c.outlineWidth), w: box.width, h: box.height };
  });
  expect(ring.style).toBe('solid');
  expect(ring.width).toBeGreaterThanOrEqual(2);
  expect(ring.w).toBeGreaterThanOrEqual(44);
  expect(ring.h).toBeGreaterThanOrEqual(44);
});

test('A11Y-COMPOSE-4: in high contrast the chosen pillar looks different from the rest', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/dev/goals/new');
  const radios = page.getByRole('radiogroup', { name: 'Part of life' }).getByRole('radio');
  await expect(radios).toHaveCount(4);
  await radios.first().click();
  await expect(radios.first()).toHaveAttribute('aria-checked', 'true');
  const look = (el: Element) => { const c = getComputedStyle(el); return [c.borderColor, c.borderWidth, c.borderStyle, c.outlineStyle].join(','); };
  expect(await radios.first().evaluate(look)).not.toBe(await radios.nth(1).evaluate(look));
});
