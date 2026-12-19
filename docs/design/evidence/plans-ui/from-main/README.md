# The plan screen from `main` (merged #563), 18 Dec 2026

Re-captured at 390 px in Plain, Dawn and Dusk from `main` at `bff9944`, at 3× pixel density for the teaser video
(1,170 px wide). Preview pages: `/dev/you/membership?plans` (choosing, in the trial) and `?plans&paid` (moving to a
longer plan). Payments were given a placeholder address, so the Pay button shows as members will see it. Nothing was paid.

- `teaser/`: for the video. The "Staging" badge that every preview build shows is **hidden in the picture only**. The
  app itself is unchanged. Per look:
  - `picker-monthly`: as it opens.
  - `picker-12-months`: with Best value chosen.
  - `choose-12-months-screen`: the first screen a phone shows.
  - `choose-page`: the whole page.
  - `move`: moving to a longer plan.
- `as-built/`: the same screens exactly as the build shows them, badge included.

Checked in every look: no console errors, no sideways scroll, no card off the screen, no text cut off, and the cards
in each row the same height.
