/**
 * Plain must look exactly as it does on main. When Muheez agrees to change it, the screens that change are named here,
 * with the pull request that changes them. The list counts in that pull request only, so after the merge it stops
 * by itself and every later one is compared with the new Plain. A screen named here must really have changed.
 */
const AGREED = [
  { // B-03 and B-04 (UX Auditor, 22 Dec): an overspent month says so on one line, and Members' columns no longer print on top of each other beside the details, on a laptop only.
    pr: 692, states: [], pages: ['money-over', 'money-long'],
    admin: ['1440 Members', '1440 Members, one open', '1440 Members, long name open', '1440 Members, no match'], // states/admin.mjs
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

/** On a pull request GitHub sets GITHUB_REF to refs/pull/<number>/merge. */
export function changedOnPurpose(kind, name, ref = process.env.GITHUB_REF ?? '', agreed = AGREED) {
  const pr = Number(/^refs\/pull\/(\d+)\//.exec(ref)?.[1] ?? 0);
  return agreed.some((entry) => entry.pr === pr && (entry[kind] ?? []).includes(name));
}

/** Whether Plain is right, given how many pixels differ from main: none, unless it's changed on purpose, and then some. */
export const plainOk = (changedPixels, onPurpose) => (onPurpose ? changedPixels !== 0 : changedPixels === 0);
