# Today's first download against the 200 KB aim (study, 26 Dec 2026)

Reviewer, #830 26 Dec 01:56. A study only: nothing is changed. Measured on `main` at `043c911e`, built as production builds it. The count comes from `scripts/check-bundle-size.mjs`.

**Today, signed in: 206.8 KB gzip in 50 files** (JavaScript only, as the budget counts it). The aim is 200 KB and the held limit 212 KB.

## The five largest parts

These are gzip shares, estimated from each file's source map (a module's share of the raw bytes times the file's gzip size).

| # | Part | File | gzip (est.) | Could it load after the first screen? |
|---|---|---|---:|---|
| 1 | `react-dom` | `index-*.js` | 41.2 KB | **No.** Nothing draws without it. |
| 2 | `@supabase/auth-js` | `slowReads-*.js` | 27.7 KB | **Not as things stand.** See below. |
| 3 | `react-router` | `slowReads-*.js` | 26.5 KB | **No.** It picks the page. |
| 4 | `src/routes/today/Today.tsx` | `Today-*.js` | 10.8 KB | **No:** it is the first screen. Its below-the-fold parts (`TodayMore`, the sheets) already load later. |
| 5 | `@tanstack/query-core` | `slowReads-*.js` and `App-*.js` | 7.1 KB | **No.** Every read on the screen goes through it. |

Next in size come `src/app/routes.tsx` (5.0 KB, the route table), `@supabase/postgrest-js` (4.7 KB) and `@supabase/supabase-js` (3.2 KB).

## What could leave the first download without anything moving

Only code the first screen never draws, or code that draws only after a tap.

| Change | Saves (est.) | Why nothing moves |
|---|---:|---|
| **Split the shared `ui` file.** Today pays for UI parts it never uses: `Tabs`, `FormErrors`, `EmptyState`, `Hero`, `Toggle`, `SubHeader`, `GoalRing`, `SegmentedControl`, `VoiceNote`. | about 2.9 KB | They aren't on Today. The page they belong to would fetch them instead. |
| **Load the how-to player on tap.** `HowToSheet` (the video sheet) loads with Today; the "Watch how" link would stay where it is. | about 1 KB | The link is plain text; the sheet opens only when tapped. |
| **Feed-only icons and the reaction shapes** (in `icons.tsx` and `ui/constants.ts`) | about 0.5 KB | Community draws them, not Today. |

**Together that's about 4.4 KB, to about 202 KB: close, but not under 200.**

## What it would take to get under 200

- **The Supabase client** (`auth-js`, `postgrest-js`, `supabase-js`, about 36 KB) is already off the first read: TODAY-FAST's `today_start` goes out from `main.tsx` with the saved sign-in, before the client loads (`src/lib/startRead.ts`).
- **What still needs it now:** `AuthProvider` and `AppGate` ask the client who she is before Today draws.
- **If the gate trusted the saved sign-in for the first screen** and loaded the client just after it, Today would drop by about 30–36 KB.
- **That touches sign-in:** a token that needs refreshing, a session taken away, a second tab. So it's a design to agree before any code, not a small change.
- **Not worth it:** trimming cards that can show above the fold (missed day, slept off, membership, overdue, prayer place). Loaded late, they'd appear after the screen and push it down.

## Caveats

- The per-module numbers are estimates from source maps. The file totals are exact.
- Removing a module's code doesn't lower gzip by exactly its share. The gains above should be measured on a build before anything is promised.

## What was done (29 December, on Monday 4 January's joined version)

Only the imports and Community's icons. The video sheet stays in its own page's files, so nothing loads later than it did: Today already asks for "Watch how" after it has painted, and a sheet that loaded on a tap could fail to come.

| CI's production build | before | after |
|---|---:|---:|
| Today, signed in | 211.8 KB | **209.1 KB** |
| Sign in | 164.8 KB | **157.7 KB** |
| Website, first visit | 59.7 KB | 59.8 KB |
