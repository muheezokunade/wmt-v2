/**
 * Plain must look exactly as it does on main. When Muheez agrees to change it, the screens that change are named here,
 * with the pull request that changes them. The list counts in that pull request only, so after the merge it stops
 * by itself and every later one is compared with the new Plain. A screen named here must really have changed.
 */
const AGREED = [
  { // COMMUNITY-MOCKUP (Muheez, 22 Dec): the feed's redesign is for Plain too.
    pr: 636,
    states: ['voice: voice rant, ready', 'voice: voice rant, playing', 'photo: 1 in a post', 'photo: 2 in a post', 'photo: 4 in a post',
      'photo: photo that can’t open', 'long text: a post and reply',
      // New post: the types in a row, no third prompt (UX-COMMUNITY N-42, P-17).
      'photo: one photo, before posting', 'photo: four photos, before posting', 'photo: a file that isn’t a photo',
      // Community's new look (Muheez's approved boards, 22 Dec).
      'long text: family and thread', 'offline and errors: Community, not in a family yet'], // run.mjs
    pages: ['community', 'community-new', 'community-post', 'community-moderation', 'family', 'seasons',
      'member-community', 'member-community-new', 'member-family-view', 'member-seasons-view', 'member-family'], // check.mjs
  },
  { // B-03 and B-04 (UX Auditor, 22 Dec): an overspent month says so on one line, and Members' columns no longer print on top of each other beside the details, on a laptop only.
    pr: 692, states: [], pages: ['money-over', 'money-long'],
    admin: ['1440 Members', '1440 Members, one open', '1440 Members, long name open', '1440 Members, no match'], // states/admin.mjs
  },
  { // UX-SYSTEM (UX Auditor N-01, N-05, N-07, 22 Dec): one shape for buttons, a drawing on empty screens, fewer help icons.
    pr: 746,
    states: ['long text: a post and reply', 'long text: editing a goal', 'offline and errors: Community, not in a family yet',
      'offline and errors: bail-out refused', 'offline and errors: certificates didn’t load', 'offline and errors: goal not saved',
      'photo: 1 in a post', 'photo: 2 in a post', 'photo: 4 in a post', 'photo: a file that isn’t a photo', 'photo: donation proof chosen',
      'photo: four photos, before posting', 'photo: one photo, before posting', 'photo: photo that can’t open',
      'recitation: listening settings', 'voice: voice rant, playing', 'voice: voice rant, ready'], // states/run.mjs
    pages: ['member-week', 'member-goals-new', 'member-goal-edit', 'member-community', 'member-seasons-view', 'member-family',
      'member-community-new', 'member-notifications', 'member-quran-index', 'member-money', 'member-money-budget', 'member-money-plan', 'member-settings'], // check.mjs
    admin: ['All payments', 'CSV downloaded', 'Disputes', 'Pending or failed', 'Possible duplicates', 'Refunds', 'as an admin', 'early-exit fee',
      'no match', 'with the nightly check'].flatMap((name) => [390, 820, 1440].map((width) => `${width} Payments, ${name}`)), // states/admin.mjs
  },
  { // PAUSE-FOLLOWUPS (UX Auditor): it asks before a pause is cancelled, and says when the fee moves.
    pr: 669, states: [], pages: ['member-pause'], // check.mjs
  },
  { // UX-YOU, Membership (UX Auditor, 22 Dec): the dates, amounts and terms said plainly, plan cards two across, receipts.
    pr: 727, admin: [],
    pages: ['membership', 'renewal', 'membership-unpaid', 'membership-more-time', 'membership-cancel-error', 'member-membership'],
    states: ['early exit: charge shown', 'early exit: still in the trial', 'early exit: cancelling', 'early exit: couldn’t cancel', 'early exit: cancelled',
      'offline and errors: early-exit charge didn’t load'],
  },
];

/* The same in each of these pull requests, so they merge one after another without a clash. */
AGREED.push(
  { // UX-GROW, Learn (UX Auditor, 22 Dec): Add a course in three steps, and a Learn tab that opens on it when there's no course.
    pr: 708, states: [], admin: [],
    pages: ['learn', 'learn-add', 'learn-empty', 'learn-missing', 'learn-course-forms', 'member-learn'],
  },
  { // UX-GROW, Qur'an 2 (UX Auditor, 22 Dec): Memorise as one list, Revision, the recitation check and Focus.
    pr: 715, admin: [], states: [],
    pages: ['quran-memorise', 'quran-memorise-words', 'revision', 'recitation', 'quran-revision-saved', 'quran-revision-real',
      'quran-revision-empty', 'quran-check-real', 'quran-focus', 'quran-focus-journal', 'quran-focus-card', 'member-quran-revision', 'member-quran-check'],
  },
  { // UX-GROW, Qur'an 3 (UX Auditor, 22 Dec): the ayah sheet. It carries #715's changes until that merges.
    pr: 716, admin: [], states: [],
    pages: ['quran-ayah-sheet', 'quran-ayah-words', 'quran-memorise', 'quran-memorise-words', 'revision', 'recitation',
      'quran-revision-saved', 'quran-revision-real', 'quran-revision-empty', 'quran-check-real', 'quran-focus', 'quran-focus-journal',
      'quran-focus-card', 'member-quran-revision', 'member-quran-check'],
  },
);

/* 22 Dec's release, several agreed changes in one pull request. #704's digits and naira sign are on most of these; the rest are #668, #677, #692,
   #699, #708, #714, #715, #726 and #727. Compared with main + #704 as well, where every difference left belonged to one of them (#27, 22 Dec). */
AGREED.push({
  pr: 774,
  pages: ['member-today', 'member-close', 'member-goals', 'member-goals-new', 'member-goals-plan',
    'member-goals-review', 'member-goals-wrapped', 'member-goal-edit', 'member-missed-note', 'member-grow',
    'member-quran-revision', 'member-quran-check', 'member-learn', 'member-money', 'member-donations',
    'member-money-budget', 'member-money-plan', 'member-you', 'member-membership', 'member-grace',
    'member-certificates', 'member-welcome-5'],
  states: ['certificate: earned, in the list', 'early exit: cancelled', 'early exit: cancelling', 'early exit: charge shown', 'early exit: couldn’t cancel',
    'early exit: still in the trial', 'long text: Today', 'long text: a goal open', 'long text: a post and reply', 'long text: editing a goal',
    'long text: family and thread', 'long text: goals', 'long text: month recap', 'offline and errors: bail-out refused', 'offline and errors: early-exit charge didn’t load', 'offline and errors: goal not saved',
    'photo: 1 in a post', 'photo: 2 in a post', 'photo: 4 in a post', 'photo: donation proof chosen', 'photo: photo that can’t open',
    'recap: month recap', 'recap: month recap, couldn’t save', 'recap: month recap, review filled', 'recap: month so far', 'recap: year Wrapped',
    'recap: year Wrapped, big numbers', 'voice: voice rant, playing', 'voice: voice rant, ready'],
  admin: [
    // On every width.
    ...['Members, long name open', 'Members, one open', 'Missed days, all', 'Missed days, donations', 'Missed days, note playing',
      'Missed days, overdue', 'Missed days, to confirm', 'Payments, All payments', 'Payments, CSV downloaded', 'Payments, Disputes',
      'Payments, Pending or failed', 'Payments, Possible duplicates', 'Payments, Refunds', 'Payments, a member open with refund and mark paid', 'Payments, as an admin',
      'Payments, early-exit fee', 'Payments, no match', 'Payments, with the nightly check']
      .flatMap((name) => [`390 ${name}`, `820 ${name}`, `1440 ${name}`]),
    // On a laptop only: "Who signed up" is new in the menu.
    ...['Extensions', 'Extensions, as an admin', 'Families', 'Free days', 'Free days, remove asked',
      'Members', 'Members, no match', 'Problems', 'Problems, handled', 'Second step, code asked'].map((name) => `1440 ${name}`),
  ],
});

/* After the release of 22 December. Also the same in each of these pull requests. */
AGREED.push(
  { // UX-GOALS (UX Auditor M-31 to M-36, N-37 to N-41, 22 Dec): words, fields and empty screens, in every look. Muheez approves the screens.
    pr: 701,
    states: ['recap: month recap', 'recap: month so far', 'recap: month recap, review filled', 'recap: month recap, couldn’t save',
      'recap: year Wrapped', 'recap: year Wrapped, big numbers', 'long text: goals', 'long text: a goal open',
      'long text: editing a goal', 'long text: month recap', 'offline and errors: goal not saved'], // states/run.mjs
    pages: ['goals', 'goal-new', 'goals-plan', 'member-goals', 'member-goals-year', 'member-goals-archive', 'member-goals-new',
      'member-goals-plan', 'member-goals-review', 'member-goals-wrapped', 'member-goal-edit'], // check.mjs
  },
  { // UX-GROW, Money (UX Auditor, 22 Dec): one monthly plan, amounts as they're read, a shorter zakat check, and how to pay a donation.
    pr: 706, states: [], admin: [],
    pages: ['money', 'money-goals', 'money-budget', 'money-over', 'money-empty', 'money-long', 'money-new', 'money-new-error', 'money-entry',
      'money-plan', 'money-goals-open', 'money-goals-empty', 'money-zakat', 'money-zakat-result', 'donations', 'donations-history', 'donations-history-real',
      'member-money', 'member-money-budget', 'member-money-plan', 'member-money-goals', 'member-donations'],
  },
  { // DELETE-STOPS-PAYMENTS and M-49 (UX Auditor, 22 Dec): what happens to the membership and card, the download, and a way out.
    pr: 722, states: [], pages: ['delete', 'delete-filled', 'delete-error', 'member-delete'], admin: [],
  },
  { // UX-YOU, pause and leave (UX Auditor, 22 Dec): who votes, what a miss costs, a booked pause first, a count in comeback mode.
    pr: 732, states: [],
    pages: ['grace', 'grace-pick', 'grace-sheet', 'grace-error', 'grace-empty', 'grace-loading', 'grace-long', 'grace-comeback', 'grace-comeback-full',
      'grace-comeback-empty', 'grace-pause', 'grace-pause-some', 'grace-paused', 'member-grace', 'member-pause', 'member-comeback'],
  },
  { // FREE-DAYS (Muheez, 22 Dec): built on #727, so its screens too; the trial's words and the Terms say the free days are kept.
    pr: 735, admin: [],
    pages: ['membership', 'renewal', 'membership-unpaid', 'membership-more-time', 'membership-cancel-error', 'member-membership', 'terms-excluded'],
    states: ['early exit: charge shown', 'early exit: still in the trial', 'early exit: cancelling', 'early exit: couldn’t cancel', 'early exit: cancelled',
      'offline and errors: early-exit charge didn’t load'],
  },
  { // DELETE-SIGN-UPS (Muheez, 22 Dec): built on #722, so its screens too; they and Privacy say sign-ups go with the account.
    pr: 736, states: [], pages: ['delete', 'delete-filled', 'delete-error', 'member-delete', 'public-excluded'], admin: [],
  },
  { // SPELLING (Muheez, 22 Dec): "Maa shaa Allaah" on wins, "Jazaakumullahu khayran" after closing the day.
    pr: 763, states: ['offline and errors: Close your day, saved on this phone'], pages: ['community'], // run.mjs, check.mjs
  },
);

AGREED.push(
  { // The second set of 22 Dec, tried against main as one: every screen the pull requests joined in #778 change.
    pr: 778,
    states: [
      'certificate: earned, in the list', 'certificate: earned, opened', 'early exit: cancelling', 'early exit: charge shown',
      'early exit: couldn’t cancel', 'early exit: still in the trial', 'long text: a goal open', 'long text: a post and reply',
      'long text: editing a goal', 'long text: goals', 'long text: month recap', 'offline and errors: bail-out refused',
      'offline and errors: certificates didn’t load', 'offline and errors: goal not saved', 'photo: 1 in a post', 'photo: 2 in a post',
      'photo: 4 in a post', 'photo: a file that isn’t a photo', 'photo: donation proof chosen', 'photo: four photos, before posting',
      'photo: one photo, before posting', 'photo: photo that can’t open', 'recap: month recap', 'recap: month recap, couldn’t save',
      'recap: month recap, review filled', 'recap: month so far', 'recap: year Wrapped', 'recap: year Wrapped, big numbers',
      'recitation: listening settings', 'voice: microphone blocked', 'voice: playing it back', 'voice: recorded, ready to send', 'voice: recording',
      'voice: upload failed', 'voice: uploading', 'voice: voice rant, playing', 'voice: voice rant, ready',
      'offline and errors: Close your day, saved on this phone',
    ],
    pages: [
      'member-week', 'member-goals', 'member-goals-year', 'member-goals-archive', 'member-goals-new', 'member-goals-plan', 'member-goals-review',
      'member-goals-wrapped', 'member-goal-edit', 'member-missed-note', 'member-community', 'member-community-new', 'member-seasons-view',
      'member-family', 'member-notifications', 'member-quran-index', 'member-money', 'member-money-budget', 'member-money-plan',
      'member-money-goals', 'member-you', 'member-settings', 'member-grace', 'member-pause', 'member-comeback', 'member-certificates',
      'member-welcome-1', 'member-welcome-2', 'member-welcome-3', 'member-welcome-4', 'member-welcome-5', 'member-welcome-6',
    ],
    admin: ['390', '820', '1440'].flatMap((width) => [
      'Extensions', 'Extensions, as an admin', 'Families', 'Members', 'Members, long name open', 'Members, no match', 'Members, one open', 'Missed days, all',
      'Missed days, donations', 'Missed days, note playing', 'Missed days, overdue', 'Missed days, to confirm', 'Payments, All payments',
      'Payments, CSV downloaded', 'Payments, Disputes', 'Payments, Pending or failed', 'Payments, Possible duplicates', 'Payments, Refunds',
      'Payments, a member open with refund and mark paid', 'Payments, as an admin', 'Payments, early-exit fee', 'Payments, no match',
      'Payments, with the nightly check', 'Problems', 'Problems, handled', 'Second step, code asked',
    ].map((name) => `${width} ${name}`)).concat('1440 Free days', '1440 Free days, remove asked'), // the laptop's menu says "Slept-off days"
  },
);

AGREED.push(
  { // WED-FINAL (the new Today and Community, 22 Dec), measured against main at 390, 820 and 1440. Put the pull request's number in
    // the joined set (wed-all).
    pr: 789, admin: [],
    pages: ['today', 'today-first-day', 'today-overdue', 'today-locked', 'today-long-name', 'close',
      'community', 'community-new', 'community-post', 'community-moderation', 'family', 'seasons', 'feed-options', 'feed-reply', 'feed-new-record',
      'welcome-4', 'welcome-4-error', 'welcome-5', 'welcome-6-family', 'welcome-6-long', 'welcome-6-waiting', 'terms-excluded',
      'you', // the Watch links, one size larger
      // A season keeps to the app's column: nothing changes on a phone.
      ...['820', '1440'].flatMap((width) => ['season-running', 'season-ended', 'season-failed'].map((name) => `${width} ${name}`)),
      'member-today', 'member-close', 'member-goal-edit', 'member-community', 'member-family-view', 'member-seasons-view', 'member-family',
      'member-community-new', 'member-welcome-4', 'member-welcome-5', 'member-welcome-6'], // check.mjs
    states: ['long text: Today', 'long text: family and thread', 'long text: a post and reply', 'long text: a goal open', 'long text: editing a goal',
      'offline and errors: Close your day, saved on this phone', 'offline and errors: Community, not in a family yet',
      '820 offline and errors: goal not saved', '1440 offline and errors: goal not saved', // on a phone the MUST pill is behind Save
      'photo: 1 in a post', 'photo: 2 in a post', 'photo: 4 in a post', 'photo: photo that can’t open', 'photo: a file that isn’t a photo',
      'photo: one photo, before posting', 'photo: four photos, before posting', 'voice: voice rant, playing', 'voice: voice rant, ready'], // run.mjs
  },
);

AGREED.push(
  { // The rest of Wednesday's set, in the same pull request, measured against main b11c57ee at the three widths (Claude 1 and Claude 7, 23 Dec):
    // the Qur'an home and its shared pills and rows, Deactivate on a member's panel, and the grouped admin menu on a laptop.
    pr: 789,
    pages: ['grow-quran', 'quran-grow', 'quran-grow-browse', 'quran-grow-circle', 'quran-grow-empty', 'quran-grow-error', 'quran-grow-form', 'quran-grow-long',
      'quran-check-real', 'quran-reader-settings', 'quran-reader-tracked', 'quran-reader-verses', 'quran-revision-saved',
      'admin-member-open', 'admin-members', 'admin-members-none',
      'admin-problems', 'admin-problems-empty', 'admin-problems-error', 'admin-problems-handled', 'admin-problems-long',
      '1440 admin-families', '1440 admin-free-days', '1440 admin-free-day-error', // the button sits next to its box
      'member-grow', 'member-quran-revision'], // check.mjs
    states: ['recitation: ready', 'recitation: playing, word marked', 'recitation: couldn’t play', 'recitation: none for this page', 'recitation: listening settings'], // run.mjs
    admin: [...['390', '820', '1440'].flatMap((width) => ['Members, one open', 'Members, long name open', 'Problems', 'Problems, handled'].map((name) => `${width} ${name}`)),
      ...['Extensions', 'Extensions, as an admin', 'Families', 'Free days', 'Free days, remove asked', 'Members', 'Members, no match', 'Missed days, all',
        'Missed days, donations', 'Missed days, note playing', 'Missed days, overdue', 'Missed days, to confirm', 'Payments, All payments', 'Payments, CSV downloaded',
        'Payments, Disputes', 'Payments, Pending or failed', 'Payments, Possible duplicates', 'Payments, Refunds', 'Payments, a member open with refund and mark paid',
        'Payments, as an admin', 'Payments, early-exit fee', 'Payments, no match', 'Payments, with the nightly check', 'Second step, code asked'].map((name) => `1440 ${name}`)], // states/admin.mjs
  },
);

AGREED.push(
  { // THU-ALL (Thursday's small changes, 24 Dec), measured against Wednesday's pages at 390, 820 and 1440. #802.
    // (Muheez's yes: 23 Dec.)
    pr: 802, admin: [],
    states: ['photo: donation proof chosen', 'long text: family and thread', 'long text: month recap', 'early exit: cancelled',
      'recap: month recap', 'recap: month so far', 'recap: month recap, review filled', 'recap: month recap, couldn’t save',
      'recap: year Wrapped', 'recap: year Wrapped, big numbers', '820 offline and errors: bail-out refused', '1440 offline and errors: bail-out refused'],
    pages: ['weekly-story', 'story-card-2', 'story-card-3', 'story-card-4', 'story-card-5', 'today-locked', 'goal-new', 'goals-plan',
      'welcome-1', 'welcome-1-empty', 'welcome-1-moved', 'welcome-2', 'welcome-2-chosen', 'welcome-3', 'welcome-3-chosen', 'welcome-4',
      'welcome-4-error', 'welcome-5', 'welcome-6', 'welcome-6-family', 'welcome-6-long', 'welcome-6-waiting',
      'money-new', 'money-new-error', 'money-entry', 'money-plan', 'money-budget', 'renewal', 'missed-voice', 'missed-donation', 'missed-again',
      'grace-pause', 'grace-pause-some', 'grace-paused', 'you-move', 'you-move-error', 'you-move-queued', 'you-move-kept', 'you-report', 'you-report-error',
      '390 admin-member-open', '1440 admin-member-open', '820 terms-excluded', '1440 terms-excluded', '820 public-excluded', '1440 public-excluded', // shorter lines on wide screens
      '1440 admin-members', '1440 admin-members-none', // more room between two rows of chips
      'member-today', // a missed day further back than yesterday is named
      'member-week', 'member-goals-archive', 'member-goals-new', 'member-goals-review', 'member-goals-wrapped', 'member-money-budget', 'member-money-plan',
      'member-membership', 'member-missed-note', 'member-pause',
      ...[1, 2, 3, 4, 5, 6].map((step) => `member-welcome-${step}`)],
  },
);

AGREED.push(
  // FRI-SMALL (after Thursday's set): one (i) on the savings goal form in place of six. #807.
  { pr: 807, admin: [], states: [
    'long text: Today', 'long text: a goal open', 'long text: editing a goal',
    '820 offline and errors: goal not saved', '1440 offline and errors: goal not saved', // on a phone the MUST pill is behind Save
  ], pages: [
    'money-goals-open',
    // One word, MUST, in place of "Must do" and "non-negotiable" (Muheez, 23 Dec).
    'today', 'today-long-name', 'today-overdue', 'welcome-5', '390 close', '820 close',
    'terms-excluded', 'public-excluded', // Terms and Privacy
    'member-today', 'member-goal-edit', 'member-welcome-5', '820 member-close', '1440 member-close',
  ] },
  { // FAMILY-MUST: Settings says the family sees how many MUST actions are left. The rest shows only when someone has one open.
    pr: 770, states: [], admin: [], pages: ['settings', 'member-settings'],
  },
  { // ADMIN-ROLE: the Role fact and "Change role" on a member's open panel. Measured against main a1cbd328 (Claude 1, 23 Dec).
    pr: 717, states: [],
    pages: ['admin-member-open'], // check.mjs
    admin: ['390', '820', '1440'].flatMap((width) => ['Members, one open', 'Members, long name open'].map((name) => `${width} ${name}`)), // states/admin.mjs
  },
  { // M-49: Delete my account to its approved board, with what happens to the membership and card. Measured against main a1cbd328 (Claude 1, 23 Dec).
    pr: 811, states: [], admin: [],
    pages: ['delete', 'delete-filled', 'delete-error', 'member-delete'], // check.mjs
  },
);

AGREED.push(
  { // #817, Thursday's one version (c4-launch), measured against main 1b193eaa by TH-01 signed in. Muheez said yes to
    // everything in it (Reviewer, #27, 23 Dec 13:55 Lagos). Which approval each page belongs to is in #817.
    pr: 817, states: [], admin: [],
    pages: [
      // LEFT-MENU: from 1024px the five tabs are a menu on the left, and the page beside it is wider (laptop-on-thu).
      ...['certificates', 'comeback', 'donations', 'goals-archive', 'goals-new', 'goals-review', 'goals-year', 'grace', 'grow', 'learn',
        'missed-note', 'money', 'money-budget', 'money-goals', 'money-plan', 'pause', 'quran-check', 'quran-index', 'quran-revision',
        'close', 'community', 'community-new', 'family', 'family-view', 'seasons-view', 'goals', 'goals-plan', 'goal-edit', 'delete',
        'membership', 'notifications', 'welcome-5'].map((page) => `1440 member-${page}`),
      // Community, family and seasons on a tablet: one 680px column under a full-width sky (approved boards, 22 Dec).
      '820 member-community', '820 member-community-new', '820 member-family', '820 member-family-view', '820 member-seasons-view',
      // One word, MUST (#807), on Close your day at 820.
      '820 member-close',
      // Goals: KEEP-GOAL (a half-written goal is kept), 2027 goals with the cards off, a red Delete goal, and goals that carry on.
      '390 member-goals', '820 member-goals', '390 member-goals-plan', '820 member-goals-plan', '390 member-goal-edit', '820 member-goal-edit',
      // Membership: FREE-DAYS (#735), MONEY-AFTER-STOPPING, PAY-WRONG and paying for your own card.
      '390 member-membership', '820 member-membership',
      // Notifications: UX-TODAY part 3 (N-11, N-22, P-10), and the late-payment and pair-ended notices.
      '390 member-notifications', '820 member-notifications',
      // M-49: Delete my account to its approved board (#811).
      '390 member-delete', '820 member-delete',
      // MUST on the welcome's step 5 (#807). Your week is off this list: main has it now, so it matches main (run 51461972737).
      '390 member-welcome-5', '820 member-welcome-5',
      // Today (DAY-ONE, MUST, the family's MUST, the left menu), You as Muheez approved it (YOU-LOOK, 22 Dec) and Settings (FAMILY-MUST #770, the
      // free name), at every width.
      ...[390, 820, 1440].flatMap((width) => ['today', 'you', 'settings'].map((page) => `${width} member-${page}`)),
    ],
  },
);

AGREED.push(
  { // c5-friday (#859, Friday 25 Dec): only what differs from main today, each agreed by Muheez (Reviewer, #830 01:48), pictures on #830.
    pr: 859,
    admin: [390, 820, 1440].flatMap((width) => [
      // OWNER-ONLY: an admin's Payments page says only the owner sees payments; the owner's open member shows "Show WhatsApp number".
      'Payments, as an admin', 'Members, one open', 'Members, long name open',
      // "Family Falah" reads "Falah family" (423fc36a).
      'Families',
      // Why the day was missed, "See what happened", and clearing only some (650000, 660000).
      'Missed days, to confirm', 'Missed days, note playing', 'Missed days, overdue', 'Missed days, all', 'Missed days, donations',
    ].map((name) => `${width} ${name}`)).concat([
      // "Falah family" in the laptop list; OWNER-ONLY: an admin's menu has no Payments and no Free days.
      '1440 Members', '1440 Extensions, as an admin',
    ]), // states/admin.mjs
    pages: [
      // The family sentence (c8-family-words): settings and welcome step 5.
      ...[390, 820, 1440].flatMap((width) => ['settings', 'welcome-5'].map((page) => `${width} member-${page}`)),
      // "See what happened" on Today and on a missed day's item (650000, 660000), and TODAY-BACK: Today as before #789 (Muheez's
      // choice), pictures on #830.
      ...[390, 820, 1440].flatMap((width) => ['today', 'missed-note'].map((page) => `${width} member-${page}`)),
      // Big numbers: the line under the number on New goal (690000).
      ...[390, 820, 1440].map((width) => `${width} member-goals-new`),
      // c1-welcome-keeps: the welcome steps' buttons.
      '390 member-welcome-1', '390 member-welcome-2', '390 member-welcome-3',
      ...[390, 820, 1440].flatMap((width) => ['welcome-4', 'welcome-6'].map((page) => `${width} member-${page}`)),
      // The 10-minute recorder keeps room for the waveform.
      '1440 member-community-new',
      // c4-no-membership: "There's no active WMT membership with …", and only "Use a different account" after a refusal that won't
      // change (Muheez's yes, #830 06:12). The sign-in page differs only for someone sent on from an old address (c4-moved-here).
      'auth-no-space',
    ], // check.mjs
    states: [
      // "See what happened" on the missed day's item, and New goal's failure words.
      'offline and errors: bail-out refused', 'offline and errors: goal not saved',
      // The 10-minute recorder (TEN-MINUTES: room for Stop, a smaller timer, "Send opens at 2:00. Recording stops at 10:00."; Claude 4,
      // #830 02:07), and the donation proof on the item page with "See what happened". The other four voice states are the same
      // as main again since c4-record-always (Reviewer, #830 03:26).
      'voice: recording', 'voice: microphone blocked', 'photo: donation proof chosen',
      // TODAY-BACK: Today as before #789 (Muheez's choice), pictures on #830. With long text it is taller than main's (2111 against
      // 1285 at 390), the whole page there (Reviewer, #830 07:43).
      'long text: Today',
      // c5-tab-bar-laptop: on a laptop the bar above the tab bar stays at the bottom. The sample pages draw the phone's tab bar at
      // every width, and on main the comment bar measured it and stood 49 px up; members' laptop menu is on the left (#830 03:06).
      ...['1 in a post', '2 in a post', '4 in a post', 'a file that isn’t a photo', 'four photos, before posting', 'one photo, before posting',
        'photo that can’t open'].map((state) => `1440 photo: ${state}`),
    ], // states/run.mjs
  },
  { // NOTES-ON-WHATSAPP (Reviewer, #830 26 Dec; waits for Muheez's yes): a missed day's voice note is sent in the WMT WhatsApp
    // group, so "Record" reads "Send" (the owed note on Today and in Notifications), and the "Watch how" film, which shows a note
    // recorded in the app, is gone from the missed card (Today is shorter by its row). Nothing else on either page.
    pr: 881, states: [], admin: [],
    pages: ['member-today', 'member-notifications'], // check.mjs
  },
);
AGREED.push(
  { // c4-saturday-2 (#897, Saturday 26 Dec, rebuilt from #894): what differs from main, each waiting for or given Muheez's yes (Reviewer, #830 07:12).
    // With #911 and #912 joined in (Reviewer, #830 13:02): Today with long text is shorter at 390 (M-13) and has "Now" (P-11).
    // #912's Who signed up isn't in any picture or state.
    pr: 897, states: ['long text: Today'], admin: [],
    pages: [
      // Today: #869 NEWCOMERS (the practice day's words), #881 NOTES-ON-WHATSAPP ("Send" for "Record", no "Watch how" film), and
      // #911 TODAY-TEN's ten fixes.
      'member-today',
      // Notifications: #881, the owed note's "Record" reads "Send".
      'member-notifications',
      // Welcome 4: #869, "Nothing starts until you finish." under "Save and finish later", and "count from your first day".
      'member-welcome-4',
    ], // check.mjs
  },
  { // Monday's join (#908): SOLO, NO-FEE, FEE-WORDS, FEE-DEADLINE and donation day, each accepted with pictures. Looked at side by
    // side with main before listing (Claude 5, #830 26 Dec). Today, Notifications and Welcome 4 differ only by #897's pieces and
    // match main again once #897 is in, so they aren't listed here.
    pr: 908,
    admin: ['Members, one open', 'Members, long name open'], // states/admin.mjs: the sheet's Solo switch, "Keep them as buddies", Membership fee
    states: ['cancelling: still in the trial', // states/run.mjs: "You're in your 10 days" for "your free trial" (FEE-WORDS)
      // After Cancel, the page reads the membership again and the harness answers every read empty. On main that empty answer
      // shows "NO FEE · WMT is free."; with NO-FEE the read also asks my_fee_status, the harness refuses it, and the page keeps
      // what Cancel set: "MEMBERSHIP · CANCELLED, Your access runs to …". Run with states/run.mjs on both (Claude 5, #830 26 Dec).
      'cancelling: cancelled'],
    pages: [
      'member-settings', // "Your family and your buddy see your daily %" (SOLO)
      'member-membership', // the days as the big words before paying, and "your 10 days" (FEE-WORDS)
      'member-welcome-5', // "You record … and give …, It goes to the charity" (FEE-WORDS), "Your family and your buddy" (SOLO), first-day line (NEWCOMERS)
    ], // check.mjs
  },
);
AGREED.push(
  { // c4-today-ten (#911, 26 Dec): ten Today fixes inside the restored page (B-02, M-13, M-14, M-15, N-26, N-27, N-36, P-08,
    // P-09, P-11; Reviewer, #830 09:30).
    // Unseen states: Today with long text is 123px shorter at 390 (M-13's gaps) and has "Now" by the dot (P-11) at 820 and 1440.
    pr: 911, states: ['long text: Today'], admin: [],
    pages: ['member-today'], // check.mjs (Reviewer, 11:52: Notifications and Welcome 4 match its base)
  },
);
AGREED.push(
  { // YEAR-WRAP (Muheez, 31 Dec): the year's Wrap is a new page, always on its own evening sky, in Plain too.
    pr: 1105, admin: [],
    states: ['recap: year Wrapped', 'recap: year Wrapped, big numbers', 'recap: year Wrapped, joined as it ended'], // states/run.mjs
    pages: [
      'member-goals-wrapped', // the page itself
      'member-goals-year', // its row reads "Your 2026 Wrap"
      'member-today', // the card that opens it: these are taken at the real time, and it shows from 31 December
    ], // check.mjs
  },
);
AGREED.push(
  { // OLD-AND-NEW (Muheez, 1 January): Members has an "Existing" filter beside New.
    pr: 1115, states: [], pages: [],
    admin: ['Members', 'Members, one open', 'Members, long name open', 'Members, no match'], // states/admin.mjs
  },
);
AGREED.push(
  { // FIND-MEMBER (Muheez, 1 January): a member's page finds a buddy and a mentor by a few letters, not in one long list.
    pr: 1117, states: [],
    pages: ['admin-member-open'], // check.mjs
    admin: ['Members, one open', 'Members, long name open'], // states/admin.mjs
  },
);
AGREED.push(
  { // Saturday 2 January's join (#1126): ADMIN-WORDS (approved with pictures, 29 Dec). Missed days' first tile says how many
    // members can't tick, and under it how many things are overdue. The lists at 390 and 820 show it; one open doesn't.
    // MISSED-TABS (Muheez, 2 January): the same pages, with To do, Confirmed and Cleared in tabs, and three tiles.
    // LEADERBOARD (Muheez, 2 January): its line on Community, and what the name switch says in Settings, a season, Privacy and Terms.
    pr: 1126, states: ['offline and errors: Community, not in a family yet'],
    pages: ['community', 'member-community', 'settings', 'member-settings', 'season-running', 'season-ended', 'terms-excluded', 'public-excluded'],
    admin: ['Missed days, overdue', 'Missed days, all', 'Missed days, donations',
      '1440 Missed days, to confirm', '1440 Missed days, note playing'], // states/admin.mjs
  },
);
AGREED.push(
  { // GOAL-WINDOW-OWNER (Muheez, 2 January): on a laptop the owner's side menu has one more line, Goal setting, so every admin
    // page differs by it. An admin has no such line, and 390 and 820 have no side menu. GOAL-STEPS isn't here: these servers
    // run without VITE_GOAL_STEPS, so they show the one-page form, the same as main's. Its own test is e2e/goal-steps.spec.ts.
    pr: 1135, states: [], pages: [],
    admin: ['Extensions', 'Families', 'Free days', 'Free days, remove asked', 'Members', 'Members, long name open', 'Members, no match',
      'Members, one open', 'Missed days, all', 'Missed days, donations', 'Missed days, note playing', 'Missed days, overdue',
      'Missed days, to confirm', 'Payments, All payments', 'Payments, CSV downloaded', 'Payments, Disputes', 'Payments, Pending or failed',
      'Payments, Possible duplicates', 'Payments, Refunds', 'Payments, a member open with refund and mark paid', 'Payments, early-exit fee',
      'Payments, no match', 'Payments, with the nightly check', 'Problems', 'Problems, handled', 'Second step, code asked',
    ].map((name) => `1440 ${name}`), // states/admin.mjs
  },
);
/** On a pull request GitHub sets GITHUB_REF to refs/pull/<number>/merge. '820 name' counts at that width only. */
export function changedOnPurpose(kind, name, ref = process.env.GITHUB_REF ?? '', agreed = AGREED, width = null) {
  const pr = Number(/^refs\/pull\/(\d+)\//.exec(ref)?.[1] ?? 0);
  return agreed.some((entry) => entry.pr === pr && [name, `${width} ${name}`].some((n) => (entry[kind] ?? []).includes(n)));
}

/** Whether Plain is right, given how many pixels differ from main: none, unless it's changed on purpose, and then some. */
export const plainOk = (changedPixels, onPurpose) => (onPurpose ? changedPixels !== 0 : changedPixels === 0);
