# Claude 4's open PRs and branches (26 Dec, 17:40 Lagos)

For the Reviewer's list (#830, 14:42 and 14:44). **Nothing is closed or deleted.** 77 branches start with `c4-`.
"In `main`" was checked by content, not by commits: `git merge-tree` of the branch onto today's `main` (`a83db261`'s base) gives `main`'s own tree, so nothing of it is left. Squash merges hide commits, so the commit counts alone would mislead.

## 1. Already in `main` (11, plus merged PRs)
Their whole change is in `main`; closing them loses nothing.
- `c4-belt-time`, `c4-done-row-wait` (#886), `c4-excused-moved`, `c4-launch-night` (#809), `c4-merged-753`, `c4-merged-762`, `c4-night-order-friday` (#850), `c4-npm-overrides` (#805), `c4-slow-css` (#788), `c4-title-wait` (#803), `c4-welcome-flake` (#795).
- PRs merged, with a branch left behind: `c4-docs-today` (#888), `c4-moved-actions` (#799), `c4-rest-move` (#896), `c4-launch` (#817), `c4-newcomers-trial` (#870, folded into #869).

## 2. Finished, not in `main` yet
| Branch | PR | What it takes |
|---|---|---|
| `c4-saturday-2` | #897 | Tonight, 18:00. Carries #869, #880, #882, #881, #884, #911 and #912, so those five PRs and `c4-today-ten`, `c4-unfinished-sign-ups` are in `main` after it. |
| `c4-newcomers`, `c4-one-release`, `c4-quran-walk` | #869, #880, #884 | In #897: close once it's merged. |
| `c4-card-number`, `c4-today-200`, `c4-offline-size` | #887, #890, #891 | Taken over by Claude 5 in #918 (one commit each): close once #918 is merged. |
| `c4-mushaf-next`, `c4-failure-focus`, `c4-small-four` | none | The same, in #918. |
| `c4-leaderboard` | none | Taken over as #921 (`910000`). |
| `c4-focus-night` | #919 | Accepted (`f407d13e`). Base `c4-saturday-2`: after 18:00, `main` merged in, base changed to `main`. Sunday. |
| `c4-focus-challenges` | #923 | All of c544 in at `549dd732`. #919 merged in after it; Sunday if green by 15:00, else Monday. |
| `c4-reactivate-fee` | #898 | Accepted; after Monday. Needs `main` merged in (it's 17 behind; conflicts expected in the join pages). |
| `c4-solo`, `c4-donation-day` | #868, #871 | Green against `c4-newcomers`. After #897, base to `main` and `main` merged in; each needs a fresh number from `990000` up if it misses its night. |
| `c4-goal-time`, `c4-excused-anytime` | #877, #878 | Wait for Muheez's yes. `main` merged in when he says yes (18 behind; conflicts in the goal pages). |
| `c4-salah-alerts` | none | Pictures only; to be rebuilt as code on today's version (on my list), once Muheez says yes to its pictures. |
| `c4-ai-report` | none | The encrypted AI study for the Reviewer. A document, not for `main`. |

## 3. Can be closed
Nothing of these is waiting: each was a try, a rehearsal, pictures, a plan, or was replaced by a later branch that went out.
- **Replaced by a later version that went out:** `c4-saturday` (#894, by `c4-saturday-2`), `c4-friday`, `c4-friday-2`, `c4-friday-try`, `c4-sunday`, `c4-nights`, `c4-today-done`, `c4-today-back`, `c4-today-back-old-welcome`, `c4-today-back-one-column`, `c4-merged-748`, `c4-admin-laptop`, `c4-admin-laptop-main`, `c4-n40`, `c4-must-wed`, `c4-findings`, `c4-first-night-rf`, `c4-privacy`, `c4-first-month`, `c4-no-buddy`, `c4-ten-minutes`, `c4-true-words`, `c4-owner-wait`, `c4-record-always`, `c4-moved-here`, `c4-no-membership`, `c4-life-first`, `c4-newcomers-words`.
- **Rehearsals and trials:** `c4-evening-rehearsal`, `c4-newcomers-rehearsal`, `c4-solo-rehearsal`, `c4-d20-night`.
- **Pictures and plans** (their code is in #919 and #923): `c4-focus-plan`, `c4-focus-night-pictures`, `c4-focus-challenges-pictures`, `c4-salah-alerts-plan`.
- **Proposals Muheez didn't take:** `c4-home-join`, `c4-sideways` (left out of #918, "not this month").
- **Keep:** `c4-pictures` holds every picture linked from #830.

**Check before closing:** the "replaced" list is from what went out each night. A few of them (`c4-first-month`, `c4-true-words`, `c4-no-membership`, `c4-moved-here`) don't apply onto `main` cleanly, so I'll compare each file with `main` before anyone closes them, and move anything missing into group 2.
