/**
 * Plain must look exactly as it does on main. When Muheez agrees to change it, the screens that change are named here,
 * with the pull request that changes them. The list counts in that pull request only, so after the merge it stops
 * by itself and every later one is compared with the new Plain. A screen named here must really have changed.
 */
const AGREED = [
  { // DELETE-STOPS-PAYMENTS and M-49 (UX Auditor, 22 Dec): what happens to the membership and card, the download, and a way out.
    pr: 722, states: [], pages: ['delete', 'delete-filled', 'delete-error', 'member-delete'], admin: [],
  },
  { // DELETE-SIGN-UPS (Muheez, 22 Dec): built on #722, so its screens too; they and Privacy say sign-ups go with the account.
    pr: 736, states: [], pages: ['delete', 'delete-filled', 'delete-error', 'member-delete', 'public-excluded'], admin: [],
  },
  { // PAUSE-FOLLOWUPS (UX Auditor): it asks before a pause is cancelled, and says when the fee moves.
    pr: 669, states: [], pages: ['member-pause'], // check.mjs
  },
];

/** On a pull request GitHub sets GITHUB_REF to refs/pull/<number>/merge. */
export function changedOnPurpose(kind, name, ref = process.env.GITHUB_REF ?? '', agreed = AGREED) {
  const pr = Number(/^refs\/pull\/(\d+)\//.exec(ref)?.[1] ?? 0);
  return agreed.some((entry) => entry.pr === pr && (entry[kind] ?? []).includes(name));
}

/** Whether Plain is right, given how many pixels differ from main: none, unless it's changed on purpose, and then some. */
export const plainOk = (changedPixels, onPurpose) => (onPurpose ? changedPixels !== 0 : changedPixels === 0);
