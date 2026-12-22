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
  { // UX-GROW, Qur'an reading (UX Auditor, 22 Dec): room in the Mushaf's frame, square page buttons, Memorise as one list.
    pr: 712, admin: [],
    states: ['recitation: ready', 'recitation: playing, word marked', 'recitation: couldn’t play', 'recitation: none for this page',
      'recitation: listening settings'], // states/run.mjs
    pages: ['reader', 'quran-reader-settings', 'quran-reader-verses', 'quran-reader-tracked', 'quran-memorise', 'quran-memorise-words'],
  },
  { // UX-GROW, Qur'an 2 (UX Auditor, 22 Dec): Revision, the recitation check and Focus. It also carries #712's changes until that merges.
    pr: 715, admin: [],
    states: ['recitation: ready', 'recitation: playing, word marked', 'recitation: couldn’t play', 'recitation: none for this page',
      'recitation: listening settings'],
    pages: ['reader', 'quran-reader-settings', 'quran-reader-verses', 'quran-reader-tracked', 'quran-memorise', 'quran-memorise-words',
      'revision', 'recitation', 'quran-revision-saved', 'quran-revision-real', 'quran-revision-empty', 'quran-check-real',
      'quran-focus', 'quran-focus-journal', 'quran-focus-card', 'member-quran-revision', 'member-quran-check'],
  },
];

/** On a pull request GitHub sets GITHUB_REF to refs/pull/<number>/merge. */
export function changedOnPurpose(kind, name, ref = process.env.GITHUB_REF ?? '', agreed = AGREED) {
  const pr = Number(/^refs\/pull\/(\d+)\//.exec(ref)?.[1] ?? 0);
  return agreed.some((entry) => entry.pr === pr && (entry[kind] ?? []).includes(name));
}

/** Whether Plain is right, given how many pixels differ from main: none, unless it's changed on purpose, and then some. */
export const plainOk = (changedPixels, onPurpose) => (onPurpose ? changedPixels !== 0 : changedPixels === 0);
