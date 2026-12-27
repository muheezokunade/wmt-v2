# My progress: the monthly report

The approved design is `WMT-My-progress-template.pdf` (`all-pages.jpg` shows its six pages side by side). The member in it is made up.
`build.mjs` drew it from `sample.mjs`. `findings.mjs` holds the rules for what the report may say. Nothing here is app code: use it as the
drawing and the rules, not as files to import.

Every member gets it, free. The first one covers January and opens on 1 February. It stays switched off until the owner has seen the real pages.

## The six pages

| Page | What it says |
|---|---|
| 1 | How many days counted, and the difference from the month before |
| 2 | The month as a calendar, the longest run, the average day |
| 3 | The strongest and hardest day of the week, and when they were halfway through their day |
| 4 | Each goal beside the month before, and the five prayers |
| 5 | Every month since the first one, totals, belts |
| 6 | One thing to carry forward, their own review words, one focus |

## Rules

1. **Private.** Only the member can open it. No admin, buddy or family member can, and no notice to anyone else mentions it. It leaves the
   phone only when the member taps Share or saves the PDF.
2. **Nothing in it hints at excused days,** because the member may share it. Those days look like any other day. A prayer's place on those days
   counts as the member ticked it, so all five prayers always have the same "out of". No page, file name or gap says otherwise.
3. **A line with too little behind it is left out,** never guessed: a weekday needs three of that day, a comparison needs three days on each side,
   and "the hardest day" needs at least two missed days and a third of all of them. `findings.mjs` has each one.
4. **A hard month is told kindly and truthfully.** No blame and no "you failed". When fewer than half the days counted, page 1 leads with
   the days that did.
5. **Leave, pauses and days before they joined** never count for or against them. They're left out of every "out of".
6. **No comparison with other members,** and no rank. Only with their own earlier months.
7. **No hasanat, no rewards, no ayah,** and no picture of a living thing.
8. **No AI writes any of it.** Page 6's idea comes from fixed sentences chosen by `findings.mjs`, so its heading is "One idea", not "From your
   coach". Nothing is sent outside WMT.
9. **Closed days only.** Late ticks can still change a day for 14 days after it closes, so the report reads the days as they are each time it
   opens. Nothing is stored as a finished copy.
10. **First month:** no month before, so no comparisons. Page 5 is left out until there are two months.

## What it reads

`day_results`, `task_days` (with `ticked_at`), `goals`, `tasks`, `member_stats`, the Qur'an pages logged, and the member's own month review.
One function, for the signed-in member only, returns numbers and no other member's anything. Migration number `20270223006000`.

## Who builds what

- **Numbers (Claude 4):** the function, its database tests (another member, an admin and a signed-out visitor get nothing), and rule 2's test:
  two members with the same ticks, one with excused days, get the same shape of report.
- **Pages and PDF (Claude 5):** six pages in the app's own type and skies, at 360, 390, 820 and 1440 px and at 200% text; Dawn, Dusk and
  Plain; the PDF made on the phone; loading, no data yet, first month, hard month and couldn't-load. Loaded only when opened.

Behind `VITE_MY_PROGRESS`, off in production.
