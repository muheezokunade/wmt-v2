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
      'photo: one photo, before posting', 'photo: four photos, before posting', 'photo: a file that isn’t a photo'], // run.mjs
    pages: ['member-community', 'member-community-new'], // check.mjs
  },
  { // PAUSE-FOLLOWUPS (UX Auditor): it asks before a pause is cancelled, and says when the fee moves.
    pr: 669, states: [], pages: ['member-pause'], // check.mjs
  },
];

/** On a pull request GitHub sets GITHUB_REF to refs/pull/<number>/merge. */
export function changedOnPurpose(kind, name, ref = process.env.GITHUB_REF ?? '', agreed = AGREED) {
  const pr = Number(/^refs\/pull\/(\d+)\//.exec(ref)?.[1] ?? 0);
  return agreed.some((entry) => entry.pr === pr && entry[kind].includes(name));
}

/** Whether Plain is right, given how many pixels differ from main: none, unless it's changed on purpose, and then some. */
export const plainOk = (changedPixels, onPurpose) => (onPurpose ? changedPixels !== 0 : changedPixels === 0);
