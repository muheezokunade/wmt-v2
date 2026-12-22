/**
 * Plain must look exactly as it does on main. When Muheez agrees to change it, the screens that change are named here,
 * with the pull request that changes them. The list counts in that pull request only, so after the merge it stops
 * by itself and every later one is compared with the new Plain. A screen named here must really have changed.
 */
const AGREED = [
  { // B-04 (UX Auditor, 22 Dec): Members' columns were printed on top of each other beside the details, on a laptop only.
    pr: 692, states: [], pages: [],
    admin: ['1440 Members', '1440 Members, one open', '1440 Members, long name open', '1440 Members, no match'], // states/admin.mjs
  },
  { // UX-GROW, Money (UX Auditor, 22 Dec): one monthly plan, amounts as they're read, a shorter zakat check, and how to pay a donation.
    pr: 706, states: [], admin: [],
    pages: ['money', 'money-goals', 'money-budget', 'money-over', 'money-empty', 'money-long', 'money-new', 'money-new-error', 'money-entry',
      'money-plan', 'money-goals-open', 'money-goals-empty', 'money-zakat', 'money-zakat-result', 'donations', 'donations-history', 'donations-history-real',
      'member-money', 'member-money-budget', 'member-money-plan', 'member-money-goals', 'member-donations'],
  },
];

/** On a pull request GitHub sets GITHUB_REF to refs/pull/<number>/merge. */
export function changedOnPurpose(kind, name, ref = process.env.GITHUB_REF ?? '', agreed = AGREED) {
  const pr = Number(/^refs\/pull\/(\d+)\//.exec(ref)?.[1] ?? 0);
  return agreed.some((entry) => entry.pr === pr && (entry[kind] ?? []).includes(name));
}

/** Whether Plain is right, given how many pixels differ from main: none, unless it's changed on purpose, and then some. */
export const plainOk = (changedPixels, onPurpose) => (onPurpose ? changedPixels !== 0 : changedPixels === 0);
