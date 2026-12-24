# Migration map: old WMT app → WMT v2 (MG-01)

**Status: current as of 13 Dec 2026 (Builder (Claude)).** This is the map of what the move does on
`main` today. The code is in `supabase/migrations/*migration*`, `scripts/migration/` and the
`move` step of `.github/workflows/go-live.yml`. The rules come from the Decisions tab (Dec-42 to
Dec-58). If this page and a decision disagree, the decision wins; fix this page.

Old-app source: `muheezokunade/wmt` (read-only), and its engineering docs `data-model.md`,
`business-rules.md` and `rebuild-notes.md`.

## How the move works

1. **New project, new ids, matched by email.** v2 is a separate Supabase project. A member's v2
   account is created first, through Supabase Auth's admin API (`scripts/migration/create-accounts.mjs`,
   no email sent, no password: DEC-06). The move then matches old rows to that account by email,
   lower-cased. Every moved row gets a new id, and `migration.id_map (old_table, old_id, new_id)`
   remembers it. **Running a step twice gives the same result.** One member can be moved alone
   (`p_email`). pgTAP 34 proves both.
2. **The old app is only read.** `scripts/migration/export-old.sql` runs with the read-only role
   `wmt_migration_ro` (`set default_transaction_read_only = on`) and writes CSVs inside the runner.
   `load-export.sql` loads them into the private `migration.old_*` tables. The CSVs never leave the
   runner: they're never committed, uploaded or printed.
3. **The `migration` schema is private.** Only the database owner (the runner) can use it.
   Everything the move can't do goes to `migration.issues (kind, old_table, old_id, detail)` for an
   admin. Nothing is dropped silently.
4. **One member at a time, step by step.** `scripts/migration/move-steps.sql` runs every member
   through `migration.run`, then every member through `run_history`, then every member through
   `run_records`. So a pair forms once both buddies have moved. Production (`move.sql`) and the
   dry run (`run-and-compare.sql`) include the same file, so the dry run rehearses the very steps
   production runs.
5. **Balances come from ledgers.** Coins arrive as `coin_ledger` rows and `member_stats` follows from
   them. Nothing writes a balance directly.
6. **No XP from history (Dec-45).** The whole move runs with `wmt.migrating` on, so `xp_gate` drops
   every XP row. Each member starts v2 with 0 XP and keeps their old belt, and every belt below it,
   as reached and seen.
7. **Never real member data in staging.** The weekly dry run (MG-02, `migration-dry-run.yml`) moves
   the old app into a throwaway database inside the CI runner: every migration fresh, then export,
   load, move and compare, then everything discarded. Real members go only to production, through
   `go-live.yml move`, which Muheez runs.

## The steps

| # | Function | What it does |
|---|---|---|
| 1 | `migration.run` | **Members.** Fills the profile's first name, Brother/Sister and time zone where they're still empty, and adds the WMT membership. No v2 account → issue `no_v2_account`. The member is marked `from_old_app`, so the first sign-in shows the shorter welcome (D-11). |
| 2 | `migration.run` | **Families** and who is in them, under the same names. |
| 3 | `migration.run` | **Buddy and support pairs**, only inside one family. Buddies must also be the same gender (DEC-16, DEC-25). Others → `pair_breaks_rules` / `pair_refused`, and an admin pairs them by hand in Admin → Members (Dec-57). The move is not re-run for pairs. |
| 4 | `migration.run` | **Goals and actions (Option A, Dec-42).** For each month of history, one goal per pillar ("Faith (moved from old app)") holds that month's old actions. From the cutover month on, prayer actions aren't copied (`prayer_to_builtin`): the five are built in (D-14), and a non-negotiable prayer makes that built-in prayer MUST. Unknown pillars and pause dates are reported. |
| 5 | `migration.run` | **Check-ins**, every tick, history included (Dec-42). A check-in that doesn't move is reported with its reason (`checkin_not_moved`: future, no_goal, unknown_pillar, prayer_builtin, outside_goal, duplicate, other). The compare shows old = moved + reported. |
| 5a | `run_history` → `run_grace` | **Pardons** (with their votes and the old outcome), **comeback plans** still running and **support plans** still active. These go in before days are closed, so a pardoned day closes as `pardoned`. |
| 5b | `run_history` | **Free days** (read from the old check-in rule's date list) and **booked leave**, so those days don't close as missed. |
| 6 | `run_history` | **Closes every migrated day** with v2's own engine, oldest first. History raises no new obligations, and day coins are settled back to 0 because the old coin history comes in whole (Dec-42). |
| 6b | `run_history` → `run_old_streaks` | **Old streaks (Dec-50).** A run of 30, 100 or 365 days by v2's rule gets a streak certificate dated the day it was reached, "Reached in WMT before the new app", with no XP. |
| 6c | `run_history` → `run_carried_streaks` | **The current streak carries over** (Reviewer's ruling, #27, 13 Dec). A moved member starts v2 with the old app's current streak number, read from the old app's own scoreboard as of the day before the export (`migration.old_streaks`). It is not recomputed under v2's rules. It's stored as `member_stats.carried_streak` and `carried_at`. From the next day v2's rules apply: each on-track day adds to the carried number, and a v2 missed day after `carried_at` ends the carry, after which the streak is v2's own count. No milestone XP for a carried streak (Dec-45). |
| 7 | `run_history` | **Coins**: every old transaction once (`legacy:<old id>`). |
| 8 | `run_history` | **Belts (Dec-45)**: the old belt and those below it, reached and seen, with 0 XP. |
| 9 | `run_history` | **Obligations still open** in the old app (own voice note, donation) come back open with their due times. An open buddy note → `open_buddy_note`. |
| 10 | `run_records` | **Payments**: each admin-confirmed month becomes a successful payment (`legacy-<old id>`) on a paid invoice. If the latest paid month is still running, the membership is active to its end, and renewal comes as a link (no saved card). |
| 11 | `run_records` | **Journal**: day, mood, gratitude, and the old sections joined into the reflection under headings. It keeps who each entry was shared with (family, buddy, mentor; D-18). A v2 entry the member already wrote that day wins. |
| 12 | `run_records` → `run_rants` | **Rants (Dec-53)** become Community rants, keeping author, date, text (even past 2,000 characters) and anonymity. Extra images → `rant_extra_image`. |
| — | `migration.media_plan`, `attach_*` | **Files (Dec-49, Dec-58).** Journal voice note, rant images and rant voice notes. The database side is ready; the bytes are copied **once, at the 1 Jan switch** (the beta families' included) with read-only storage access that Muheez creates. On 20 Dec the beta's rants move as text only. Moved files follow v2's 90-day rule (Dec-54). |
| — | `migration.rerun_beta_payments` | **1 Jan only (Dec-58).** The beta families kept paying in the old app until 1 Jan. Their payments made after the move come across, and paid-until moves on to match. Nothing else of theirs runs again. |

## Old table → v2 table

| Old table | v2 | Step |
|---|---|---|
| `users`, `user_profiles`, `member_onboarding_profiles` | `profiles`, `memberships`, `onboarding` (`from_old_app`) | 1 |
| `wmt_families`, `wmt_family_members` | `buddy_families`, `buddy_family_members` | 2 |
| `buddy_relationships`, `buddy_support_connections` | `buddy_pairs` (`buddy`, `support`) | 3 |
| `goals` | `goals` (one per pillar per month) and `tasks`; prayers → built-in salah | 4 |
| `checkins` | `task_days`, then `day_results` from the engine | 5, 6 |
| `pardon_requests`, `pardon_request_reviewers`, `pardon_votes` | `pardon_requests`, `pardon_reviewers`, `pardon_votes` | 5a |
| `comeback_plans`, `pip_plans` | `comeback_plans`, `support_plans` | 5a |
| free-day list in `get_member_status_range_base` | `free_days` | 5b |
| `member_leave_bookings` | `leave_days` | 5b |
| `coin_transactions` | `coin_ledger` | 7 |
| `member_belt_history` | `member_belts` (no XP) | 8 |
| `penalties` (open) | `miss_items` | 9 |
| `membership_payments` (confirmed) | `payments`, `invoices`, `subscriptions` | 10 |
| `journal_entries`, `journal_entry_shares` | `journal_entries` (`share_with`) | 11 |
| `rants` | Community posts (rant) | 12 |

**Not moved:** push subscriptions and notification preferences (phones subscribe again, D-08),
check-in receipts and events, the admin audit log, email deliveries, campaigns, side quests, steps
challenges and 2027 registrations (they come in through G-14). These stay in the old app.

**Owned by other tasks:** Qur'an circle (G-08), courses (G-07) and finance (G-09) map their
own tables.

## Running it

- **The compare fails on a mismatch (MG-02).** `migration.assert_compare(scope)` ends the dry run, and Go live's compare, in red unless: every member in scope moved, the coin sums match, no belt changed at the switch, XP is 0, every old check-in is in v2 or reported with a reason, every active old member's streak was read, and each carried streak equals the old app's number. `migration.compare_totals(scope)` prints each check.
- **Dry run (MG-02):** Actions → Migration dry run, Mondays 03:00 Lagos and on demand. It can run
  everyone, only some families (`families`), only those families exactly as Go live does
  (`as_production`), or those families and then everyone else, as on 1 Jan (`then_rest`). The log
  shows counts only.
- **The beta, 18–19 Dec:** `go-live.yml`, step `move`, families `Falah, Himmah, Sabr`, with the
  cutover date. It exports, creates accounts, moves one member at a time, then compares, all inside
  the runner. Muheez runs it (`docs/runbooks/go-live.md`, `docs/runbooks/migration-switch.md`).
- **1 Jan:** the same step with families empty and `moved_before` set, so the beta families are
  left out. Then their payments are re-run, then the media copy.

## MG-04: "Move me to the new app"

For the opt-in phase (late Jan to early Feb, 01 Engineering Design 14.5). Members move one at a time,
on their own request; the beta and the switch still use `move.sql`.

0. **Off until Muheez starts it.** The button is hidden and `request_move` refuses (`not_open`) while the
   `move_me` platform flag is off, which it is by default. Starting the moves turns that platform row on.
1. **The tap.** You → Settings → "Move me to the new app" (WMT members only) calls `public.request_move`.
   It queues one request; tapping again returns the same one. A member already moved is told so.
2. **The run.** Muheez says yes on #27, then runs **Move me (MG-04, production)** in GitHub Actions,
   one member per run at first. It exports the old app with its read-only role (nothing is ever
   written to the old app), loads it, and runs `scripts/migration/move-me.sql`.
3. **One member, all or nothing.** `migration.move_one` runs steps 1-11 for her alone, then MG-02's
   `compare_totals` scoped to her. If any gated check differs, everything rolls back and she stays
   on the old app (`kept_on_old_app`, with the names of the checks, and she sees "We couldn't move you
   yet"). If all match, she's moved and `public.old_app_accounts` marks her old account read-only on
   the v2 side. A member moved before the cutover day is never run again (the `moved_before` rule).
   **Someone who already plans in v2** keeps that plan (MOVE-ME-OWN-PLAN): the old goals stop where their own start and
   aren't carried into the next month. If they paid for this month in the old app, it counts, and their free days end.
4. **Afterwards.** The run checks MG-02's totals again for everyone moved this way, and fails if any
   differs. Each outcome is audited (`migration.move_requested`, `migration.moved`,
   `migration.kept_on_old_app`, `migration.no_old_account`).

## Decisions this map follows

Dec-42 (what moves), Dec-45 (0 XP, keep the belt), Dec-49 (old storage read-only), Dec-50 (old
streaks), Dec-53 (journal voice and rants), Dec-54 (90-day files), Dec-56 (beta 20 Dec, launch
1 Jan), Dec-57 (pairs by hand) and Dec-58 (media at the switch, beta payments).
