# TH-01: evidence for the second half of the screens

Baseline: `main` at `ca7e792`, which includes the locked certificate fix (#453). Candidate: `aa9badc`. Made-up data only, local Chromium, at 390, 820 and 1440.

| Check | Result |
| --- | --- |
| Plain against `main`, looks off | **574 of 574 captures identical** (zero-pixel threshold), first half included |
| Plain against `main`, looks on and Plain chosen | **571 of 571 identical**. Settings is left out at each width, because it gains the Looks picker. |
| axe contrast, Plain, Dawn and Dusk | **0 violations** |
| Signed-in check in hosted CI | [126 of 126 identical, 0 contrast violations](https://github.com/muheezokunade/wmt-v2/actions/runs/49827555322/job/153526524209) |
| Painted contrast (text against the pixels really behind it) | 1,022 captures, 23,576 text samples; the last 3 flags were text scrolled out of view in an open sheet, and the recheck of those screens was clean |
| Page errors | None, apart from the deliberate test crash |

The comparison and axe rows are from `aa9badc`. The full painted-contrast run was on `c889280`; after #453 it was rerun for the certificate screens only, and was clean.

The script still exits 1 locally, for one reason: Comeback with one very long unbroken word scrolls sideways in Plain at 390. `main` does exactly the same (438 px wide on a 390 px screen).

axe can't judge text over photos or see-through cards, so its zero alone proves little here. The painted-contrast check covers that. Neither replaces a person looking.

## Run it

Set up the three local servers as in [VERIFY.md](../VERIFY.md), then from this checkout:

```bash
node scripts/looks/prepare-baseline.mjs ../wmt-main   # gives main the same /dev/looks previews; never commit it there
LOOKS_ROUTE_FILTER='^(welcome|grace)' node scripts/looks/check.mjs
LOOKS_SAMPLE_SET=second-half node scripts/looks/sample-contrast.mjs
```

`LOOKS_WIDTHS=390` limits either script to one width. The screens and their states are listed in `scripts/looks/second-half.mjs`.

## Screens

Every row: Plain identical ✅, Dawn ✅, Dusk ✅. Pictures are Dawn then Dusk at 390.

| Screens | States covered | Pictures |
| --- | --- | --- |
| Grow beside the reference pictures | Dawn and Dusk at each width. The reference exists at 390 only. | [390](second-half/00-grow-beside-the-pictures-390.jpg), [820](second-half/00-grow-beside-the-pictures-820.jpg), [1440](second-half/00-grow-beside-the-pictures-1440.jpg) |
| `/signin`, `/signin/code`, `/auth/callback`, `/invite`, and the no-Space, deleting, load-failed, not-connected and joining messages | empty, filled, focus, error | [01](second-half/01-sign-in.jpg) |
| `/welcome/1` to `/welcome/6` | empty, chosen, locked, disabled, error, moved member, family, no family yet, long names | [02](second-half/02-first-run.jpg) |
| Not found, crash screen | phone menu open | [03](second-half/03-errors.jpg) |
| `/grow/quran`, `/grow/quran/revision`, `/grow/quran/check`, `/grow/quran/index` | forms open, error, empty, loading, failed, long text, circle member and admin tools, no matches | [04](second-half/04-quran.jpg) |
| `/grow/quran/read`, ayah sheet, `/grow/quran/memorise`, `/grow/quran/focus` | settings sheet, page and verse modes, word by word, revealed words, journal. Sepia and Dark paper checked by eye in both looks. | [05](second-half/05-quran-reader.jpg) |
| `/grow/learn`, `/grow/learn/:course` | forms open, error, empty, loading, failed, missing course, long text | [06](second-half/06-learn.jpg) |
| `/grow/money` and budget, plan, goals, zakat, new, edit | over budget, error, empty, loading, failed, zakat result, long text | [07](second-half/07-money.jpg) |
| `/you/grace`, comeback, pause, `/today/item/:id` | sheet, date picker, error, empty, loading, long text, paused; items open, sent back, sent, confirmed and not found | [08](second-half/08-grace-missed.jpg) |
| `/grow/money/donations`, `/you/certificates` and one certificate | empty, loading, failed, withdrawn, missing, long text. Print checked by eye in Dusk. | [09](second-half/09-donations-certificates.jpg) |
| `/community/seasons/:id`, `/today/week`, `/community/post/:id`, `/community/new`, `/community/moderation` | running, ended and failed season, all five story cards, report, reply, recording | [10](second-half/10-seasons-story-feed.jpg) |
| `/you/membership`, Move me, Report a problem, `/you/delete` | paid, unpaid, owner, renewal due, more time, errors, queued and refused moves, sheet, filled | [11](second-half/11-you.jpg) |
| `/admin/members`, `/admin/missed-days`, `/admin/extensions`, `/admin/free-days` | open record, no match, overdue, error, admin who isn't the owner | [12](second-half/12-admin-a.jpg) |
| `/admin/families`, `/admin/payments`, `/admin/problems` | refund, waiver and record forms open, nightly check, handled, empty, loading, failed, error, not allowed, long text | [13](second-half/13-admin-b.jpg) |

## Not covered

- The early-exit charge in Membership needs a real answer from the database. I checked its colours by eye with the same markup put in by hand, not through the cancel flow.
- Admin screens were checked in previews, not signed in as an admin. The hosted fixture member isn't one.
- A finished recording, uploaded photos in a post and real recitation audio.
- Safari and real phones.

## Seen on `main`, not changed here

- **The Mushaf can be too wide with Reduce motion on.** `base.css` gives every element a 0.01ms transition when a member turns on Reduce motion. When the reader re-measures its lines after the fonts settle, it can read their old size and leave the page at full size, wider than the screen. This happened in 6 of 60 loads of `main` at 390 with Reduce motion on, and 0 of 60 with transitions off. One likely fix is `transition: none` on the printed lines in `Reader.module.css`. The Qur'an fonts were blocked in these runs, so check it with the real fonts.
- Very long first names are cut at both ends in the family reveal (`/welcome/6`).
- One long unbroken word can run past the edge of a certificate, and in Plain past the edge of Comeback.
