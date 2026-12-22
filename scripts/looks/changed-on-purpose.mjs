/**
 * Plain must look exactly as it does on main. When Muheez agrees to change it, the screens that change are named here,
 * with the pull request that changes them. The list counts in that pull request only, so after the merge it stops
 * by itself and every later one is compared with the new Plain. A screen named here must really have changed.
 */
const AGREED = [
  { // M-11 (UX Auditor, 22 Dec): Wrapped is one number to a slide, and the month review asks one question at a time.
    pr: 749,
    states: ['recap: month recap', 'recap: month so far', 'recap: month recap, review filled', 'recap: month recap, couldn’t save',
      'recap: year Wrapped', 'recap: year Wrapped, big numbers', 'long text: month recap'], // states/run.mjs
    pages: ['member-goals-review', 'member-goals-wrapped'], // check.mjs
  },
  { // UX-GOALS (UX Auditor M-31 to M-36, N-37 to N-41, 22 Dec): words, fields and empty screens, in every look. Muheez approves the screens.
    pr: 701,
    states: ['recap: month recap', 'recap: month so far', 'recap: month recap, review filled', 'recap: month recap, couldn’t save',
      'recap: year Wrapped', 'recap: year Wrapped, big numbers', 'long text: goals', 'long text: a goal open',
      'long text: editing a goal', 'long text: month recap', 'offline and errors: goal not saved'], // states/run.mjs
    pages: ['goals', 'goal-new', 'goals-plan', 'member-goals', 'member-goals-year', 'member-goals-archive', 'member-goals-new',
      'member-goals-plan', 'member-goals-review', 'member-goals-wrapped', 'member-goal-edit'], // check.mjs
  },
];

/** On a pull request GitHub sets GITHUB_REF to refs/pull/<number>/merge. */
export function changedOnPurpose(kind, name, ref = process.env.GITHUB_REF ?? '', agreed = AGREED) {
  const pr = Number(/^refs\/pull\/(\d+)\//.exec(ref)?.[1] ?? 0);
  return agreed.some((entry) => entry.pr === pr && (entry[kind] ?? []).includes(name));
}

/** Whether Plain is right, given how many pixels differ from main: none, unless it's changed on purpose, and then some. */
export const plainOk = (changedPixels, onPurpose) => (onPurpose ? changedPixels !== 0 : changedPixels === 0);
