import { test } from '@playwright/test';
import { checkLargeReaderSettings } from './helpers/quran-reader';

test('Qur’an reading settings fit on iPhone without field zoom', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone');
  await checkLargeReaderSettings(page);
});
