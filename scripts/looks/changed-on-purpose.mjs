/**
 * Plain must look exactly as it does on main. When Muheez agrees to change it, the screens that change are named here,
 * with the pull request that changes them. The list counts in that pull request only, so after the merge it stops
 * by itself and every later one is compared with the new Plain. A screen named here must really have changed.
 */
const AGREED = [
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
];

/** On a pull request GitHub sets GITHUB_REF to refs/pull/<number>/merge. */
export function changedOnPurpose(kind, name, ref = process.env.GITHUB_REF ?? '', agreed = AGREED) {
  const pr = Number(/^refs\/pull\/(\d+)\//.exec(ref)?.[1] ?? 0);
  return agreed.some((entry) => entry.pr === pr && (entry[kind] ?? []).includes(name));
}

/** Whether Plain is right, given how many pixels differ from main: none, unless it's changed on purpose, and then some. */
export const plainOk = (changedPixels, onPurpose) => (onPurpose ? changedPixels !== 0 : changedPixels === 0);
