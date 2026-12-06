import { test } from '@playwright/test';
import { checkFocusSession, checkFocusTimer } from './helpers/quran-focus';

test('Finish ten verses and resume between cards', async ({ page }) => checkFocusSession(page));
test('A timed session catches up after the tab was skipped', async ({ page }) => checkFocusTimer(page));
