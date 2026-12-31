# Who owns what (AP-02, AP-03, AP-10)

**Current as of 31 Dec 2026 (#282).** Three sessions work on WMT v2: **Claude 8** and **Claude 9**, who build, and the
**Reviewer**, who reviews, merges, releases and reads production. Nobody else merges. Earlier builders have been retired; where
an older page, label or comment names one of them, this page decides who has it now.

## Owners by domain (AP-02)

An owner has the domain's open findings and any fault in it later on. Each issue carries its domain's label, and a check that
fails on main opens an issue with that label (AP-06), so the label leads here.

| Domain | Label | Owner | Open now |
|---|---|---|---|
| Architecture, database, background jobs, monitoring | `domain:jobs` | Claude 8 | #255, #260, #269 |
| Payments, coins, membership, the day's score | `domain:payments` | Claude 8 | none |
| Speed, load, storage, browser tests, checks and deploys | `domain:scale` | Claude 8, except #277, #278 and #279 | #254, #270, #280, #281, #335 |
| Scheduled checks (AP-05) | `domain:scale` | Claude 9 | #279 |
| The coach and the Qur'an | none | Claude 9 | none |
| Security, permissions, more than one Space | `domain:security` | Reviewer. A security report goes to the Reviewer by message, not on a public page | #272 |
| Releases, restore tests, scores, readiness, what blocks a merge | `domain:reviewer` | Reviewer | #261, #267, #277, #278, #282 |

Product, spending and opening to more people are the project owner's to decide. The Reviewer asks.

When an owner changes, the Reviewer says so on the board and this table changes in the next pull request.

## Every fault leaves a test (AP-03)

A fault is closed by a test that fails before the fix and passes after it. Its title starts with the finding's ID
(`F-04: two purchases at once …`), so a search for the ID finds the proof:

    git grep -nE "F-04[: ]" -- '*.test.*' '*.spec.*' supabase/tests

**Spot-checked on 30 December 2026.** On a local copy, the fault was put back, its test went red, and with the fix in place it was
green again: F-04 (a coin balance read without its lock; the real proof is the race between two sessions,
`supabase/tests/f04_coin_lock_local.sh`), F-05 (the paid period's start left where it was), F-06 (a server error tried again), F-19
(the check for tabs, newlines and backslashes taken out) and A-02 (the Space ignored in Buddy Family).

Five findings are not faults in the code, so their proof is something else: F-01 (load) the load runs, F-08 (recovery) the restore
test, F-14 (real phones) a measurement, F-15 (cost) the cost page, and F-16 a check in CI
(`scripts/engineering/architecture-check.mjs`).

## The daily report (AP-10)

The Reviewer's comments on the message board (#830) are the daily report: what is ready, what is still critical, what was fixed
and checked, which checks failed, what blocks a release and what waits for a decision. There is no second report to keep up.
