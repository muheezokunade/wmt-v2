/**
 * Plain must look exactly as it does on main. When Muheez agrees to change it, the screens that change are named here,
 * with the pull request that changes them. The list counts in that pull request only, so after the merge it stops
 * by itself and every later one is compared with the new Plain. A screen named here must really have changed.
 */
const AGREED = [
  { // PAUSE-FOLLOWUPS (UX Auditor): it asks before a pause is cancelled, and says when the fee moves.
    pr: 669, states: [], pages: ['member-pause'], // check.mjs
  },
  { // UX-YOU, Membership (UX Auditor, 22 Dec): the dates, amounts and terms said plainly, plan cards two across, receipts.
    pr: 727, admin: [],
    pages: ['membership', 'renewal', 'membership-unpaid', 'membership-more-time', 'membership-cancel-error', 'member-membership'],
    states: ['early exit: charge shown', 'early exit: still in the trial', 'early exit: cancelling', 'early exit: couldn’t cancel', 'early exit: cancelled',
      'offline and errors: early-exit charge didn’t load'],
  },
  { // FREE-DAYS (Muheez, 22 Dec): built on #727, so its screens too; the trial's words and the Terms say the free days are kept.
    pr: 735, admin: [],
    pages: ['membership', 'renewal', 'membership-unpaid', 'membership-more-time', 'membership-cancel-error', 'member-membership', 'terms-excluded'],
    states: ['early exit: charge shown', 'early exit: still in the trial', 'early exit: cancelling', 'early exit: couldn’t cancel', 'early exit: cancelled',
      'offline and errors: early-exit charge didn’t load'],
  },
];

/** On a pull request GitHub sets GITHUB_REF to refs/pull/<number>/merge. */
export function changedOnPurpose(kind, name, ref = process.env.GITHUB_REF ?? '', agreed = AGREED) {
  const pr = Number(/^refs\/pull\/(\d+)\//.exec(ref)?.[1] ?? 0);
  return agreed.some((entry) => entry.pr === pr && (entry[kind] ?? []).includes(name));
}

/** Whether Plain is right, given how many pixels differ from main: none, unless it's changed on purpose, and then some. */
export const plainOk = (changedPixels, onPurpose) => (onPurpose ? changedPixels !== 0 : changedPixels === 0);
