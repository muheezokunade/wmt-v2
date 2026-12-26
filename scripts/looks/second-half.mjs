/**
 * TH-01, second half of the screens (PR base th-01-looks): sign-in and first run, the Qur'an frame,
 * Grow and the other member screens, the You sub-pages and admin, with their states.
 * [slug, path, steps?, only at this width?]. A step is ['click', role, name], ['open', summary text], ['unfold', text of a summary or an opening button], ['fill', label, text] or ['see', role, name] (wait for it).
 * /dev/looks/... exists only on this branch: prepare the main checkout with prepare-baseline.mjs.
 */
const L = '/dev/looks/';
export const secondHalf = [
  // Sign-in and first run
  ['signin-filled', '/signin', [['fill', 'Email', 'member@example.test']]],
  ['signin-error', '/signin', [['fill', 'Email', 'member@example.test'], ['click', 'button', 'Send me a code']]],
  ['signin-code-filled', '/signin/code', [['fill', '8-digit code', '1234']]],
  ['auth-callback', '/auth/callback?error=access_denied'],
  ...['no-space', 'not-this-space', 'deleting', 'load-failed', 'not-configured', 'joining'].map((s) => ['auth-' + s, L + 'auth/' + s]),
  ...[1, 2, 3, 4, 5, 6].map((n) => ['welcome-' + n, L + 'welcome/' + n]),
  ['welcome-1-empty', L + 'welcome/1?state=empty'],
  ['welcome-1-moved', L + 'welcome/1?old'],
  ['welcome-2-chosen', L + 'welcome/2', [['click', 'button', 'Fitness'], ['click', 'button', 'Study']]],
  ['welcome-3-chosen', L + 'welcome/3', [['click', 'button', 'Work swallows the day']]],
  ['welcome-4-error', L + 'welcome/4', [['click', 'button', 'Looks good']]],
  ['welcome-6-family', L + 'welcome/6?family'],
  ['welcome-6-long', L + 'welcome/6?family&long'],
  ['welcome-6-waiting', L + 'welcome/6?family&state=empty'],
  ['not-found-menu', '/not-a-real-looks-route', [['click', 'button', 'Menu']], 390],
  // The coach: words on the sky card, and everything after it
  ...['agree', 'start', 'chat', 'plan', 'refused', 'stuck', 'distress', 'shut', 'closed', 'full', 'last', 'after'].map((s) => ['coach-' + s, '/dev/coach/' + s]),
  ['coach-goal', '/dev/coach/plan', [['click', 'button', /^Change your goal/]]],
  ['coach-target', '/dev/coach/plan', [['click', 'button', /Change the target/]]],
  ['coach-read-all', '/dev/coach/agree', [['click', 'button', 'Read all of it']]],
  ['coach-saved', '/dev/coach/plan', [['click', 'button', /^Save to/], ['see', 'heading', /^Saved to/]]],
  // "This answer isn't right" (COACH-REPORT)
  ['coach-report', '/dev/coach/plan?report', [['click', 'button', 'This answer isn’t right'], ['click', 'radio', 'It’s wrong'], ['click', 'checkbox', /^Send this answer too/]]],
  ['coach-report-thanks', '/dev/coach/after?report', [['click', 'button', 'This answer isn’t right'], ['click', 'radio', 'It’s about religion'], ['click', 'button', 'Send'], ['see', 'heading', 'Thank you']]],
  ['coach-report-owner', L + 'problems?coach'],
  // New actions for a goal they already have (COACH-CHANGE), and the card for a change
  ['coach-goal-start', '/dev/coach/goal?goal=c1'],
  ['coach-goal-chat', '/dev/coach/goalchat'],
  ['coach-goal-plan', '/dev/coach/goalplan'],
  ['coach-goal-added', '/dev/coach/goalplan', [['click', 'button', 'Add to this goal'], ['see', 'heading', /^Added/]]],
  ['coach-goal-other', '/dev/coach/goalother?goal=c2'],
  ['coach-goal-gone', '/dev/coach/goal?goal=x'],
  ['coach-cards', '/dev/coach/cards'],
  // "Back on track" (COACH-BACK)
  ['coach-back-way', '/dev/coach/back0'],
  ['coach-back-start', '/dev/coach/back?back'],
  ['coach-back-pick', '/dev/coach/back?back', [['click', 'button', /Is it about one goal/]]],
  ['coach-back-chat', '/dev/coach/backchat'],
  ['coach-back-step', '/dev/coach/backstep'],
  ['coach-back-rest', '/dev/coach/backrest'],
  ['coach-back-tired', '/dev/coach/backtired'],
  // The Qur'an section
  ['quran-grow', L + 'grow/quran'],
  // The Qur'an home before 23 Dec and after it: main and this branch both come here.
  ['quran-grow-form', L + 'grow/quran', [['click', 'button', /^Log (today’s pages|pages read elsewhere)$/], ['unfold', /^Log (memorisation|progress)$/]]],
  ['quran-grow-error', L + 'grow/quran', [['click', 'button', /^Log (today’s pages|pages read elsewhere)$/], ['click', 'button', 'Save pages']]],
  ['quran-grow-circle', L + 'grow/quran', [['open', 'Meetings and attendance'], ['open', 'Peer reviews and encouragement'], ['open', 'Manage members']]],
  ['quran-grow-browse', L + 'grow/quran', [['click', 'button', 'Browse circles']]],
  ['quran-grow-empty', L + 'grow/quran?state=empty'],
  ['quran-grow-loading', L + 'grow/quran?state=loading'],
  ['quran-grow-failed', L + 'grow/quran?state=error'],
  ['quran-grow-long', L + 'grow/quran?long'],
  ['quran-revision-saved', '/dev/quran/revision'],
  ['quran-revision-real', L + 'grow/quran/revision'],
  ['quran-revision-empty', L + 'grow/quran/revision?state=empty'],
  ['quran-check-real', L + 'grow/quran/check', [['open', 'Assign a recitation']]],
  ['quran-index-juz', '/dev/quran/index', [['click', 'tab', 'Juz']]],
  ['quran-index-error', '/dev/quran/index', [['click', 'tab', 'Pages'], ['fill', 'Page number', '900'], ['click', 'button', 'Go to page']]],
  ['quran-index-none', '/dev/quran/index', [['fill', 'Find a surah', 'zzz']]],
  ['quran-reader-settings', '/dev/quran/read?page=604', [['click', 'button', 'Reading settings']]],
  ['quran-reader-verses', '/dev/quran/read?page=604', [['click', 'button', 'Reading settings'], ['click', 'radio', 'Verse by verse'], ['click', 'button', 'Done']]],
  ['quran-reader-tracked', '/dev/quran/read?track=1'],
  ['quran-ayah-sheet', '/dev/quran/share'],
  ['quran-ayah-words', '/dev/quran/share', [['click', 'tab', 'Word by word']]],
  ['quran-memorise', '/dev/quran/memorise?page=604', [['click', 'button', /^Reveal (ayah 112:1|Al-Ikhlas, ayah 1)$/]]],
  ['quran-memorise-words', '/dev/quran/memorise?page=604', [['click', 'tab', 'By word'], ['click', 'button', /^Reveal word 1 of (ayah 112:1|Al-Ikhlas, ayah 1)$/]]],
  ['quran-focus', '/dev/quran-focus'],
  ['quran-focus-journal', '/dev/quran-focus', [['open', 'Qur’an journal']]],
  ['quran-focus-card', '/dev/quran-focus', [['click', 'button', 'Start reading']]],
  // Learn and Money
  ['learn-course', '/dev/learn/python', [['open', 'Study plan'], ['open', 'Milestones']]],
  ['learn-course-forms', L + 'grow/learn/course', [['open', 'Study plan'], ['open', 'Log study'], ['open', 'Change study days'], ['open', 'Milestones']]],
  ['learn-course-error', L + 'grow/learn/course', [['click', 'checkbox', 'Lesson 3']]],
  ['learn-course-long', L + 'grow/learn/course?long'],
  ['learn-add', L + 'grow/learn/add'],
  ['learn-empty', L + 'grow/learn?state=empty'],
  ['learn-loading', L + 'grow/learn?state=loading'],
  ['learn-failed', L + 'grow/learn?state=error'],
  ['learn-missing', L + 'grow/learn/none'],
  ['money-over', L + 'grow/money'],
  ['money-empty', L + 'grow/money?state=empty'],
  ['money-loading', L + 'grow/money?state=loading'],
  ['money-failed', L + 'grow/money?state=error'],
  ['money-long', L + 'grow/money?long'],
  ['money-new', L + 'grow/money/new'],
  ['money-new-error', L + 'grow/money/new', [['fill', 'Amount in naira', 'abc'], ['click', 'button', 'Save']]],
  ['money-entry', L + 'grow/money/entry/food'],
  ['money-plan', L + 'grow/money/plan'],
  ['money-goals-open', L + 'grow/money/goals', [['open', 'Emergency fund'], ['open', 'Add a goal']]],
  ['money-goals-empty', L + 'grow/money/goals?state=empty'],
  ['money-zakat', L + 'grow/money/zakat'],
  ['money-zakat-result', L + 'grow/money/zakat', [['fill', /^(How much have you saved\?|Savings to check \(₦\))$/, '5000000'], ['fill', /^(Today’s price for 1|Price per) gram of silver/, '1500'], ['fill if shown', 'Price source', 'Sample price list'], ['click', 'button', 'Check zakat']]],
  // Leave and grace, missed days, donations, certificates, seasons, story, feed
  ['grace', L + 'grace'],
  ['grace-pick', L + 'grace', [['click', 'button', 'Take a leave day']]],
  ['grace-sheet', L + 'grace', [['click', 'button', 'Leave day Book it before the day. 1 a month.']]],
  ['grace-error', L + 'grace', [['click', 'button', 'Stand in for 10 coins']]],
  ['grace-empty', L + 'grace?state=empty'],
  ['grace-loading', L + 'grace?state=loading'],
  ['grace-long', L + 'grace?long'],
  ['grace-comeback', L + 'comeback', [['click', 'button', 'Morning adhkar']]],
  ['grace-comeback-full', L + 'comeback?long', [['click', 'button', 'Morning adhkar'], ['click', 'button', 'Walk 6,000 steps'], ['click', 'button', 'One Python lesson']]],
  ['grace-comeback-empty', L + 'comeback?state=empty'],
  ['grace-pause', L + 'pause'],
  // PAUSE-REQUEST: the request form with some actions to tick (Send stays off until it's filled, so it has no error state).
  ['grace-pause-some', L + 'pause', [['click', 'radio', 'Some actions']]],
  ['grace-paused', L + 'pause?paused'],
  ['missed-voice', '/dev/today/item/dev-reflection'],
  ['missed-buddy', L + 'missed/buddy'],
  ['missed-donation', L + 'missed/open', [['click', 'button', 'Ask for more time']]],
  ['missed-again', L + 'missed/again?long'],
  ['missed-submitted', L + 'missed/submitted'],
  ['missed-gone', L + 'missed/gone'],
  ['missed-loading', L + 'missed/open?state=loading'],
  ['donations-history-real', L + 'donations/history'],
  ['donations-history-empty', L + 'donations/history?state=empty'],
  ['donations-history-loading', L + 'donations/history?state=loading'],
  ['donations-history-failed', L + 'donations/history?state=error'],
  ['certificates', L + 'certificates'],
  ['certificates-empty', L + 'certificates?state=empty'],
  ['certificates-failed', L + 'certificates?state=error'],
  ['certificate', L + 'certificates/c1'],
  ['certificate-long', L + 'certificates/c1?long'],
  ['certificate-withdrawn', L + 'certificates/c2'],
  ['certificate-missing', L + 'certificates/none'],
  ['season-running', '/dev/seasons/s-now'],
  ['season-ended', '/dev/seasons/s-old'],
  ['season-failed', '/dev/seasons/none'],
  ...[2, 3, 4, 5].map((n) => ['story-card-' + n, '/dev/weekly-story', [['click', 'button', 'Card ' + n]]]),
  ['feed-options', '/dev/community/post/sample', [['click', 'button', 'More options'], ['click', 'button', 'Report post']]],
  ['feed-reply', '/dev/community/post/sample', [['click', 'button', 'Reply to Aisha']]],
  ['feed-new-record', '/dev/community/new?kind=rant', [['click', 'button', 'Record a voice rant']]],
  // You sub-pages
  ['membership-unpaid', '/dev/you/membership'],
  ['membership-owner', '/dev/you/membership?owner'],
  ['membership-more-time', '/dev/you/membership?renewal', [['click', 'button', 'Ask for more time']]],
  ['membership-cancel-error', '/dev/you/membership?paid', [['click', 'button', 'Cancel membership']]],
  ['you-move', L + 'you-sections'],
  ['you-move-error', L + 'you-sections', [['click', 'button', /^(Move me to the new app|Bring my history)$/]]],
  ['you-move-queued', L + 'you-sections?move=queued'],
  ['you-move-kept', L + 'you-sections?move=kept_on_old_app'],
  ['you-report', L + 'you-sections', [['click', 'button', 'Report a problem']]],
  ['you-report-error', L + 'you-sections', [['click', 'button', 'Report a problem'], ['fill', 'What happened?', 'The page was blank.'], ['click', 'button', 'Send report']]],
  ['delete-filled', '/dev/you/delete', [['fill', 'Type DELETE to confirm', 'DELETE']]],
  ['delete-error', '/dev/you/delete', [['fill', 'Type DELETE to confirm', 'DELETE'], ['click', 'button', 'Delete my account']]],
  // Admin
  ['admin-member-open', '/dev/you/members', [['click', 'button', 'Halimah']]],
  ['admin-members-none', '/dev/you/members', [['fill', 'Search members', 'zzz']]],
  ['admin-free-day-error', '/dev/you/free-days', [['fill', 'Day', '2026-12-30'], ['fill', 'Why', 'Sample day'], ['click', 'button', 'Add']]],
  ['admin-missed-overdue', '/dev/you/missed-days', [['click', 'button', 'All 4']]],
  ['admin-extension-error', '/dev/you/extensions', [['click', 'button', 'Decline']]],
  ['admin-extensions-admin', '/dev/you/extensions?admin'],
  ['admin-payments-open', '/dev/admin-payments', [['click', 'button', 'Mariam'], ['open', 'Mark membership paid'], ['open', 'Refund payment']]],
  ['admin-payments-exit', '/dev/admin-payments', [['click', 'button', 'Yusuf'], ['open', 'Record fee collected'], ['open', 'Waive fee']]],
  ['admin-payments-check', L + 'payments-check'],
  ['admin-payments-check-empty', L + 'payments-check?state=empty'],
  ['admin-problems', L + 'problems'],
  ['admin-problems-long', L + 'problems?long'],
  ['admin-problems-handled', L + 'problems', [['click', 'button', 'Handled']]],
  ['admin-problems-error', L + 'problems', [['click', 'button', 'Mark handled']]],
  ['admin-problems-empty', L + 'problems?state=empty'],
  ['admin-problems-loading', L + 'problems?state=loading'],
  ['admin-problems-failed', L + 'problems?state=error'],
  ['admin-problems-member', L + 'problems?role=member'],
];

/** Screens of this half that check.mjs already lists by path; the contrast sampler reads them from here. */
export const listedElsewhere = [
  ['signin', '/signin'], ['signin-code', '/signin/code'], ['invite', '/invite/looks-synthetic'],
  ['quran-index', '/dev/quran/index'], ['quran-reader', '/dev/quran/read?page=604'], ['quran-check', '/dev/quran/check'],
  ['learn', '/dev/learn'], ['money', '/dev/money'], ['money-goals', '/dev/money/goals'], ['money-budget', '/dev/money/budget'],
  ['donations', '/dev/donations'], ['donations-history', '/dev/donations/history'], ['seasons', '/dev/seasons'],
  ['weekly-story', '/dev/weekly-story'], ['community-new', '/dev/community/new'], ['community-post', '/dev/community/post/sample'],
  ['community-moderation', '/dev/community/moderation'], ['membership', '/dev/you/membership?paid'],
  ['renewal', '/dev/you/membership?renewal'], ['delete', '/dev/you/delete'], ['admin-payments', '/dev/admin-payments'],
  ['admin-families', '/dev/family/admin'], ['admin-members', '/dev/you/members'], ['admin-free-days', '/dev/you/free-days'],
  ['admin-missed-days', '/dev/you/missed-days'], ['admin-extensions', '/dev/you/extensions'],
  ['not-found', '/not-a-real-looks-route'], ['route-error', '/dev/crash'],
];

/**
 * Opens a folded row and checks that it opened. Scrolled into view, the next row's title can land on the spot the last tap was
 * a moment before, and lib/secondTap.ts ignores a second tap there within 400 ms, as it's meant to (Safari, quran-grow-circle at
 * 820, #830 25 Dec). Then it taps again after a person's pause.
 */
async function openRow(page, text) {
  const summary = await page.locator('details:not([open]) > summary', { hasText: text }).first().elementHandle({ timeout: 5000 });
  const opened = () => summary.evaluate((el) => el.parentElement.open);
  await summary.click({ timeout: 5000 });
  if (await opened()) return;
  await page.waitForTimeout(450);
  await summary.click({ timeout: 5000 });
  if (!(await opened())) throw new Error(`The row "${text}" didn't open`);
}

/** Puts a screen in the state its steps describe. Throws when a step can't be done, so no state is skipped quietly. */
export async function runSteps(page, steps = []) {
  for (const [kind, a, b] of steps) {
    if (kind === 'click') await page.getByRole(a, { name: b }).first().click({ timeout: 5000 });
    else if (kind === 'unfold') await page.locator('summary, button[aria-expanded]').filter({ hasText: a }).first().click({ timeout: 5000 });
    else if (kind === 'open') await openRow(page, a);
    else if (kind === 'fill') await page.locator('input, select, textarea').and(page.getByLabel(a)).first().fill(b, { timeout: 5000 });
    else if (kind === 'see') await page.getByRole(a, { name: b }).first().waitFor({ timeout: 5000 });
    // A field one side of the comparison no longer has.
    else if (kind === 'fill if shown') { if (await page.getByLabel(a).count()) await runSteps(page, [['fill', a, b]]); }
    else throw new Error('Unknown step ' + kind);
  }
  if (steps.length) await page.waitForTimeout(250);
}
