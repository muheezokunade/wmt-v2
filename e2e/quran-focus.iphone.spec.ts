import { test } from '@playwright/test';
import { checkFocusSession, checkFocusTimer } from './helpers/quran-focus';

test.skip(({ browserName }) => browserName !== 'webkit', 'Use the iPhone WebKit project');
test('iPhone reading session and resume', async ({ page }) => checkFocusSession(page));
test('iPhone timer catches up after the tab was skipped', async ({ page }) => checkFocusTimer(page));
