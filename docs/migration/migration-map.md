# Migration map: old WMT app → WMT v2 (MG-01)

**Status: draft, part 1 (4 Dec 2026, Builder (Claude)).** This covers the tables the daily loop
and beta need. The idempotent script (`scripts/migration/`) comes in part 2, once the decisions
below are answered on #27. The source is the old app's engineering docs (`muheezokunade/wmt`,
branch `docs/engineering-explainer`: `data-model.md`, `business-rules.md`, `rebuild-notes.md`);
the target is this repo's `supabase/migrations`. 01 Engineering Design wins on engineering.

## How the move works

1. **A new project, so new ids.** v2 is a separate Supabase project. Members are matched by
   **email** (07 C20), and every moved row gets a new id. A table in a private `migration`
   schema remembers each mapping, `migration.id_map (old_table, old_id, new_id)`, so running the
   script twice gives the same result, and one member can be moved on their own (`-v email=…`).
2. **Read the old app, never write to it.** The old database is read with a read-only role and
   exported to files. The script loads those files into `migration.*` staging tables in v2, then
   upserts into the real tables. The old app stays frozen.
3. **Balances come from ledgers.** Coins and XP are imported as ledger rows (`coin_ledger`,
   `xp_ledger`), and `member_stats` follows from them (D-03 triggers). Nothing writes a balance
   directly. `private.stats_drift()` (G-03, #63) must return no rows after a run.
4. **Staging first.** MG-02 runs this weekly into staging and compares totals (members, coins,
   streaks, belts) with the old app. Production only at launch.
5. **No secrets or real data in the repo.** The export files are never committed. Tests use
   synthetic members only.

## Core map

| Old table | v2 table(s) | How |
|---|---|---|
| `auth.users`, `public.users` | `auth.users`, `profiles` | Match by email (lower-cased). New accounts get no password: members sign in with a code (DEC-06). `users.is_active` → membership `status`; `users.is_admin` → role `admin` (Muheez: `owner`). `cohort_start_date` and `rules_accepted_at` → `covenant_acceptances` (version from `rules_version`). |
| `user_profiles`, `member_onboarding_profiles` | `profiles` | `first_name` ← `preferred_name`, else the first word of `display_name`. `gender` ← brother/sister (DEC-25; `user_profiles.gender` or the onboarding one). `time_zone` ← `user_profiles.timezone` if a valid IANA zone, else `Africa/Lagos` (as the old app). City and country → the prayer city (G-17) only if both are set. |
| `onboarding_progress`, `member_growth_journeys` | `onboarding` | Members who finished onboarding in the old app are marked complete; nobody is sent through the first 10 days again. |
| *(membership in WMT)* | `memberships` | One row per member in the WMT Space, `joined_at` ← `users.created_at`. |
| `wmt_families` | `buddy_families` | Same names. |
| `wmt_family_members` | `buddy_family_members` | `joined_on` ← `assigned_at` (member-local date). |
| `buddy_relationships` (status active) | `buddy_pairs` (kind `buddy`) | `member_a < member_b` order; `started_on` ← `started_at`; ended ones with `ended_on`. v2 requires both in the same family and the same gender (DEC-25): pairs that break this are **reported, not moved** (see decisions). |
| `buddies` (older single-row model) | — | Superseded by `buddy_relationships`; used only to fill gaps, reported. |
| `buddy_support_connections`, `buddy_support_hosts` | `buddy_pairs` (kind `support`) | Only inside the same family (DEC-16); others reported. |
| `goals` (old: one row = one daily action) | `goals` + `tasks` | The old "goal" is v2's daily **action**. For the current month, each member gets one v2 goal per pillar they use (title from the pillar, target = scheduled days × actions in the month, unit "actions"), and each old goal becomes a `task`: `title` ← `text`; `schedule` ← the `schedule` weekday array (all 7 → `daily`, Mon–Fri → `weekdays`, else `days`); `at_time` ← `reminder_time` (anchor `at_time`), else `any_time`; `must` ← non-negotiable; `effective_from` ← `start_date`, `effective_to` ← `end_date`. |
| `goals` that are prayers ("Pray Fajr on time", "Pray all five") | built-in salah (`tasks.builtin`, D-14) | Not copied as actions: the five are built in. A non-negotiable prayer action → `set_salah_must` for that prayer. (Follow-up noted on D-14 review.) |
| `checkins` (goal_id, date, completed) | `task_days` | `task_id` via `id_map`; `done` ← `completed`; `ticked_at` ← `updated_at`; a fresh `mutation_id`. Imported with the lock trigger bypassed for history (a migration role), then the days are closed by the engine. |
| `checkin_mutation_receipts`, `checkin_events` | — | Not moved (the old app's own retry and audit trail). Kept in the old export. |
| *(day status, computed)* | `day_results` | Rebuilt by running `private.close_member_day` for each past day after `task_days` are in, so v2's rules make the history. MG-02 compares the old and new on-track counts per member. |
| `coin_transactions` | `coin_ledger` | One row each: `amount`; `reason` mapped (`daily_80`, `daily_100`, `buddy_daily_100_bonus`, bail-outs, transfers); `key` = `legacy:<old id>` (never collides with v2 keys); `day` ← `ref_date`. **Day coins**: the rebuilt day results must not pay a second time; see decisions. |
| `member_belt_history` | `xp_ledger` | DEC-13: XP is worked out from history, and nobody drops below the belt they hold. One `xp_ledger` row `legacy:belt-floor` tops a member up to their current belt's threshold if their worked-out XP is lower (G-04 backfill). |
| `penalties` (VN / donation obligations) | `miss_items` | Open ones move as open items with their due time; settled ones as `submitted` / `confirmed` / `bailed_out` (for G-19's donated totals). |
| `pardon_requests`, `pardon_request_reviewers`, `pardon_votes` | `pardon_requests`, `pardon_reviewers`, `pardon_votes` | Same shape (D-06). Only open requests matter for beta; decided ones move for history. |
| `member_leave_bookings` | `leave_days` | Booked (not cancelled) days. |
| *(free days)* | `free_days` | From the old free-days table, if present in the export. |
| `membership_payments` (month_start, amount, confirmed) | `payments`, `invoices`, `subscriptions` | Confirmed months → a `success` payment with reference `legacy-<old id>`, `paid_at` = `verified_at` = `confirmed_at`, and a paid invoice; the latest confirmed month → an `active` subscription to the end of that month. Unconfirmed months → nothing (members pay in v2). |
| `comeback_plans` | `comeback_plans` | Active plans only. |
| `pip_plans`, `member_support_mentors` | `support_plans` | Active plans with their mentor. |
| `journal_entries`, `journal_entry_shares` | `journal_entries` (`share_with`, D-18) | `day` ← `entry_date`; `gratitude` ← `gratitude`; `reflection` ← `went_well`, `challenge`, `body` and `tomorrow_commitment` joined with headings; `mood` mapped to 1–5; shares → `family` / `buddy` / `mentor` by who it was shared with. Images: not moved in part 1 (see decisions). |
| `push_subscriptions`, `notification_preferences` | — | Not moved: phones subscribe again in v2 (D-08). |
| `admin_audit_log`, `email_deliveries`, campaigns, side quests, steps challenges, `wmt_2027_registrations` | — | Not moved; kept in the old export. 2027 sign-ups come in through G-14. |

## Owned by other tasks (mapped there)

- **Community** (rants, du'a, wins, good deeds and their comments, reactions, reports): G-01.
- **Qur'an circle and practice**: G-08 (v2 `quran_*`).
- **Courses**: G-07 (v2 `learn_*`).
- **Finance**: G-09 (v2 `money_*`, with `money_legacy_rows` already set aside for old rows).

Those tasks own their mapping; the script calls their part when it lands.

## Questions for Muheez (part 2 waits on these)

1. **History depth.** Move check-ins from the start (needed for exact streaks and XP from history),
   or only the last 90 days plus each member's current streak and belt as starting values?
2. **Day coins.** Old `daily_80` / `daily_100` coins are already in `coin_transactions`. Should
   rebuilding day results in v2 skip paying day coins for migrated days (proposed), so nobody is
   paid twice?
3. **Pairs that break v2's rules** (a buddy across families or genders): report them for an admin
   to fix in v2 (proposed), or move them anyway?
4. **Old goals → v2 monthly goals.** Is "one v2 goal per pillar per month, holding that pillar's
   actions" right, or should members set their own goals in v2 (Plan the month) and only their
   actions move?
5. **Journal images** (`image_paths`): move into the v2 files store, or keep them in the old export?

## Part 2 (next)

- `scripts/migration/export-old.md`: how to take the read-only export (no secrets in the repo).
- `supabase/migrations/…_migration_schema.sql`: the private `migration` schema, `id_map`, the
  staging tables, and `migration.run(p_email text default null)` doing the upserts above in order
  (members → families → pairs → goals and tasks → check-ins → close days → ledgers → obligations
  → payments → journal), each step idempotent through `id_map`.
- A pgTAP test with synthetic old rows: running it twice changes nothing the second time; one
  member can be moved alone; `stats_drift()` is empty.
