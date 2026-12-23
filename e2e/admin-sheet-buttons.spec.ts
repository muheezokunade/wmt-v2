import { expect, test, type Locator } from '@playwright/test';

// The admin's long sheets, with sample data (no sign-in): both buttons are on the screen as the sheet opens, and still
// there with the reason after a save fails, on a small phone too. (UX Auditor's Mediums 13 and 14, 23 Dec.)
const SHEETS = [
  { path: '/dev/you/missed-days/undo', open: [/Halimah.*blocked by something overdue/], title: 'Undo this missed day?', field: 'Why was it wrong?', act: 'Undo the missed day', keep: 'Keep it as missed' },
  { path: '/dev/you/members', open: [/Halimah/, 'Deactivate Halimah'], title: 'Deactivate Halimah?', field: 'Why?', act: 'Deactivate', keep: 'Keep active' },
  { path: '/dev/you/members', open: [/^Inactive/, /Ruqayyah/, 'Reactivate Ruqayyah'], title: 'Bring Ruqayyah back?', field: null, act: 'Reactivate', keep: 'Not now' },
];

/** Nothing covers it: what's drawn at its top and bottom is itself. */
const onTop = (el: Locator) => el.evaluate((node) => {
  const b = node.getBoundingClientRect();
  return [b.top + 3, b.bottom - 3].every((y) => y > 0 && y < window.innerHeight && node.contains(document.elementFromPoint(b.left + b.width / 2, y)));
});

for (const sheet of SHEETS) {
  test(`the buttons of “${sheet.title}” stay on the screen`, async ({ page }, testInfo) => {
    await page.route('**/rest/v1/rpc/**', (route) => route.fulfill({ status: 500, json: { message: 'no' } }));
    const own = testInfo.project.use.viewport!;
    for (const size of testInfo.project.name === '390' ? [own, { width: 360, height: 640 }] : [own]) {
      await page.setViewportSize(size);
      await page.goto(sheet.path);
      for (const name of sheet.open) await page.getByRole('button', { name }).first().click();
      const dialog = page.getByRole('dialog', { name: sheet.title });
      const act = dialog.getByRole('button', { name: sheet.act, exact: true });
      const keep = dialog.getByRole('button', { name: sheet.keep });
      await expect(act).toBeVisible();
      const at = `${size.width}×${size.height}`;
      await expect.poll(() => onTop(act), `${sheet.act} as it opens, ${at}`).toBe(true);
      expect(await onTop(keep), `${sheet.keep} as it opens, ${at}`).toBe(true);

      if (sheet.field) {
        await dialog.getByLabel(sheet.field).fill('The app was down that evening.');
        expect(await onTop(dialog.getByLabel(sheet.field)), `what they typed, ${at}`).toBe(true);
      }
      await act.click();
      const error = dialog.getByRole('alert');
      await expect(error).toBeVisible();
      for (const part of [error, act, keep]) expect(await onTop(part), `${await part.textContent()}, after it failed, ${at}`).toBe(true);
      await keep.click();
      await expect(dialog).toHaveCount(0);
    }
  });
}
