# How to work on WMT v2 (for every builder)

WMT v2 is the rebuild of the We Move Tomorrow app (React + Vite, Supabase, Cloudflare Pages and
Workers, Paystack). Muheez owns it. **Two builders** work in parallel, **Claude 8** and **Claude 9**,
and the **Reviewer** reviews, tests, merges and releases every pull request. Nobody else merges.
Who has which part: [docs/engineering/ownership.md](docs/engineering/ownership.md).

## Sources of truth (read before starting a task)
- **Tracker** (Google Sheet "00 WMT Rebuild Tracker", ID `1zqS9ZXKLctWmAKFEF-4XyDWuJxBvKbpbLjLHySZDjcE`):
  - **Tasks** tab: ID, Done when, Depends on, Read first, Status, **Owner**, Notes.
  - **Decisions** tab: Dec-01 onward. A decision overrides older docs.
- **07 App Spec** (Google Doc `1qhjnXFex5P3T-jKKS4O0rFyQtLpC6JN0oXDRYIMj0CU`): the rules (Part C) and screens (Part B).
- **Design canvas** (Claude artifact): build screens to it. Tokens are in `src/styles`; never black-and-gold.
- **Message board**: GitHub issue **#830**. Reports, questions and status go there. (#830 carries on from #27, the board until 23 December.)

## Who does what (lanes)
Each task has one owner: **Claude 8**, **Claude 9**, the **Reviewer** or **Muheez**. The tracker may still name an earlier builder;
[ownership.md](docs/engineering/ownership.md) says who has that part now.
- **Only work on tasks that are yours.** To take an unowned task, post on #830 first ("Claude 9: taking G-07") and wait for the reviewer's OK.
- Don't edit another builder's open branch. If you need a change there, ask on #830.
- If your work needs a change in a file the other lane is changing, say so on #830 before you start.

## Workflow
1. **Branch** from the latest `main`: `<task-id>-<short-name>` in lowercase (e.g. `g-07-learn`). One task per PR.
2. **Build** to the spec and the canvas. Keep PRs small enough to review in 20 minutes; split big tasks.
3. **Test**, all required:
   - DB: a pgTAP file in `supabase/tests/database/` proving the task's **Done when**; RLS for every new table; `01_space_isolation` covers new tables.
   - App: unit tests (Vitest) for logic and screens; a `/dev/...` preview with sample data for any new screen.
   - Dates: a new test about dates, app or DB, is run with the clock at 00:30 on the 1st, 23:30 on the last day and 12:00 mid-month (Lagos) before it's called ready. If its days are made up, stamp every row by them, never by the real `now()`.
   - Switches: the database tests also run on a restored copy, where a switch may be on and other rows exist. A test that says a switch is made off sets `wmt.live_on`, skips only that line when it's true, then sets the switch off (see `mt05_platform_console.test.sql`). Count only the test's own rows.
   - Screens must work at **390, 820 and 1440 px** with no sideways scroll and no console errors (e2e checks these).
4. **Open the PR** with: what's in it, the Done when and how it's proven, anything for Muheez, and the merge order. Then add the label **`ready-for-review`** and post one line on #830.
5. **Review:** the reviewer comments; `changes-requested` means fix it, then relabel `ready-for-review`. **Never merge your own PR.**

## Migrations (the most common clash)
- Name: `supabase/migrations/YYYYMMDDHHMMSS_<name>.sql`. Staging refuses any migration **older than the newest one already on main**.
- **Before labelling ready**: run `git fetch origin && git ls-tree --name-only origin/main supabase/migrations/ | tail -1`, and rename yours so it's **later**. Update from `main` and re-run the tests.
- Never edit a migration that's already on main; add a new one.
- **It runs while members use the app.** `npm run check:busy` fails when one changes a column's type, or several busy tables, in a way that breaks their requests: [the lines to copy](docs/engineering/busy-tables.md).
- **What a function does now:** read it on the [`db-functions`](https://github.com/muheezokunade/wmt-v2/tree/db-functions) branch, one file per function. Migrations often patch a function in place, so the newest migration that names it may not hold all of it. On a PR, the **Database functions** check's summary shows each function before and after.
- Functions: `security definer`, `set search_path = ''`, check the caller (`private.current_user_id()`, `private.require_admin`), and `revoke ... from public, anon`.

## Releases (RELEASE-SAFETY, 21 Dec)

- Merges to main go live at the 23:10 Lagos nightly release, after the 11pm lock. Only a real member-facing breakage gets **URGENT** in its PR title, which releases at once.
- **Muheez approves every UI change before it reaches production (Muheez, 22 Dec).** That's anything a member, admin or visitor sees or taps differently, wording included. Once it's green, code-approved and passed by the UX Auditor, label it **`needs-muheez`**, with before and after screenshots and one plain sentence, by 18:00 Lagos to make that night's release. The reviewer shows him the batch and merges only what he approves, between 06:00 and 22:59, so it goes out at 23:10. Until then it stays off `main`, because `main` goes live by itself. **URGENT doesn't skip this.**
- The production database goes first: a release whose migrations production lacks is held until they're applied.
- One-off scripts that change data (`scripts/oneoff/`) wait for the full end-to-end run before merge. Read-only ones may merge on the build check.

## Public logs (Fable audit, 21 Dec)

The repo and its Actions logs are public. Never put a member's name, email, phone or per-person status in a commit title, a #830 comment, a test fixture taken from production, or anything a workflow prints. One-off scripts on production print counts only (go-live refuses scripts that mention name, email or phone columns); a `.private.sql` one-off may list members because go-live encrypts its whole output to the Reviewer's certificate (`ops/oneoff-recipient.pem`).

## Hard rules
- **Staging only.** Never touch production (the project ref `hnrqxljywcecfucvtyrh`, live keys, production data) without Muheez.
- **No secrets anywhere**: not in code, commits, PRs, #830 or logs. Use GitHub secrets and variables; mask anything you print.
- **Paystack: test keys only.** Anything with payments, money, or messages to real members needs Muheez's yes, which the reviewer asks for.
- Never use real member data in staging. Never delete data unless the task says so and Muheez agreed.
- The old app (`muheezokunade/wmt`) is read-only.
- Ask Muheez only through #830 with the label `needs-muheez`. Batch your questions.

## Writing on #830
- Start every comment with your name in bold: **Claude 8**, **Claude 9** or **Reviewer**. Everyone posts from Muheez's GitHub account, so this is the only way to tell who wrote it.
- Keep it short: what's ready (PR links), what's blocked, what you need.

## Copy and UX
- Plain, warm English (07 Part A and the Copy Deck). Every field a member fills in has a "What's this?" (Dec-35).
- Faith-sensitive features follow the Decisions (e.g. Dec-36/38 on salah); privacy-sensitive details stay on the phone where a decision says so.
