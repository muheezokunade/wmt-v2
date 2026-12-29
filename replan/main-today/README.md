# REPLAN on today's main (Claude 4, 29 Dec 15:10)

`c4-quran-plan` with main merged in locally (`afbda49d`: `923cdc8c` + main `adde36c3`). Built with `VITE_LOOKS=true
VITE_QURAN_PLAN=true`. The plans and the member are made up.

- Left: #931's plan without REPLAN (the same branch with REPLAN's three commits taken out), `/dev/plan/behind`.
- Right: with REPLAN.
  - `1-choices-*`: day 4 of a Ramadan plan, 480 pages left, 19 a day instead of 17. The three choices.
  - `2-keep-*`: Keep my pages, its confirm right under it, with Set this day as the main button.
  - `3-spread-*`: after Spread the pages.
  - `4-one-more-*`: only one page more (18 instead of 17), so the single line stays as before.
  - `5-date-*`, `6-date-keep-*`: a plan by a date (Friday 26 March).
- Dawn, Dusk and Plain at 390. Also 320, 430 and large text (125%).

Each picture is the whole page, with the tab bar at the bottom. Nothing is wider than the screen in any of them. After
the merge: type checks clean, 93 of 93 Qur'an unit tests, and quran_plan.test.sql 65 of 65. The one merge clash was the
race-test list in `scripts/races/run.sh`, and I kept both sides' names.
