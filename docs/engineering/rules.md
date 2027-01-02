# Rules: 07 App Spec Part C against the current app

Tracker task **V-01**. One row per rule in 07 App Spec C1 to C19, with the file and line in the current app that enforces it.

- **Code checked:** `github.com/muheezokunade/wmt` at `main` commit `ead3324` (read only; the old app is frozen). Every `file:line` below is in that commit; `scripts/check-rules-citations.mjs` in this repo re-checks them.
- **Sources used:** 07 App Spec (30 Nov 2026), and docs/engineering from PR #5 (branch `docs/engineering-explainer`, same base commit), mainly `business-rules.md`.
- **Production:** not checked. B-09 (read access to the production database) was marked Won't do on 30 Nov, so this file checks the code only. "Production" is "not checked" on every row.
- **Status values:** **Matches** (code does what 07 says today), **Differs** (code does something else; listed at the top), **New in v2** (07 marks it new or decided for v2; nothing to find in code), **Not in code** (07 describes it as today's rule but no code enforces it; usually rulebook copy only).

## Differences from 07 (read these first)

These are places where the current code does something different from what 07 says, or where 07 says "today" but nothing in code enforces it. Rows marked **New in v2** or **Decided for v2** in 07 are not repeated here unless the code works against them.

| # | 07 | What 07 says | What the code does | Evidence |
|---|---|---|---|---|
| D1 | C1, C5 (DEC-19) | The 9am voice-note deadlines and the 72-hour donation deadline run on the member's own clock. | The day cutoff is member-local, but obligation deadlines are fixed at 09:00 WAT and 23:00 WAT. | `supabase/migrations/20261026120000_fix_member_buddy_penalty_visibility.sql:60` (own note: next day 00:00 Lagos + 9 h), `:76` (donation: day 00:00 Lagos + 95 h), `:91` (buddy note) |
| D2 | C1 (DEC-17) | Free days: admins add them in a list (free_days table) with a reason and a log entry. | Free days are a hard-coded list of dates in the browser bundle. | `src/utils/date.js:3`, `src/utils/date.js:222` |
| D3 | C8 | Buddy Families of 10. | The family RPC refuses more than six members ("Choose up to six distinct members"). | `supabase/migrations/20261027120000_wmt_family.sql:80` |
| D4 | C8 (DEC-15) | Family members see all of each other's goals and tasks. | Each goal has `family_visible` (default true); a member can hide a goal from the family. 07 keeps hidden goals hidden after migration until the member opens them. | `supabase/migrations/20261027120000_wmt_family.sql:34`, `:46` |
| D5 | C5 (DEC-14) | Every missed day gets both a voice note and a donation; no other penalty types. | The database already emits both for every failed day, but the goal and UI model still offers `standard`, `vn_only`, `donation_only`. | `src/constants/app.js:19`, `supabase/migrations/20261026120000_fix_member_buddy_penalty_visibility.sql:59`, `:74` |
| D6 | C6 (DEC-18) | Admins choose the pardon panel. | The panel is a fixed list of reviewer IDs written into a migration. | `supabase/migrations/20261106120000_fix_buddy_pardon_active_panel.sql:19`, `:73` |
| D7 | C10 (DEC-13) | Belts by total XP. | Belts by months completed and completion rate, evaluated by a scheduled SQL job. | `supabase/migrations/20260701090000_automatic_belt_progression.sql:164`, `:312` |
| D8 | C19 (DEC-20) | Pay from day 8, keeping the free days left, also when paid before the first check-in (the first month starts when they end), renew on that date, 5 days' grace after a failed charge. | Unpaid fee blocks ticking from the 5th of every month; payments confirmed by hand. | `src/constants/app.js:71`, `src/utils/membership.js:60`, `src/App.jsx:575` |
| D9 | C7 | Goal edit window runs noon to noon on the member's own clock. | The window is computed at 12:00 WAT. | `src/utils/date.js:155`, `src/utils/date.js:168` |
| D10 | C10 | Coin limits: 50 a month sent and received, transferred coins can't pay bail-outs, no transfers while anything is overdue. | Transfers allow any whole number up to the sender's balance; no monthly cap or overdue check found. | `supabase/migrations/20260616_coin_transfers.sql:51`, `:78` |
| D11 | C10 | The buddy +1 is paid once a day per member, only to the buddy on record at the cutoff. | The bonus is unique per recipient and date, so a buddy with two members who both hit 100% gets one coin, not two; it is recomputed on each tick rather than at the cutoff. | `supabase/migrations/20260616_coin_rule_adjustments.sql:104` |
| D12 | C13 | Default schedule: morning plan after Fajr, 8pm nudge under 50%, 10pm last call under 80%, Sunday 6pm weekly story; quiet hours 11:30pm to 5am; at most 4 pushes a day. | The push cron sends a 09:00 morning push and a 20:30 evening push. No quiet hours, no daily cap and no prayer-time timing found. | `supabase/functions/push-cron/index.ts:140`, `:146` |
| D13 | C6 (DEC-23) | Early-exit charge after the trial. Removed by Muheez, 22 Dec 2026: leaving is free. | Only rulebook copy; no code calculates or charges it. | `src/constants/wmtRules.js:135` |
| D14 | C1 | The rulebook asks for 5 to 10 daily actions. | Not enforced; the launchpad offers 3 to 5. 07 already says so. | `src/constants/wmtRules.js:33`, `src/constants/growth.js:1` |
| D15 | C1 (DEC-19) | Copy says "11pm your time". | Rulebook copy says "11pm WAT" while the code uses the member's zone. | `src/constants/wmtRules.js:33`, `src/utils/date.js:21` |
| D16 | C8 | Halfway-point buddy reassignment (rulebook). | Not automated; only change requests and admin action. 07 already says so. | `src/constants/wmtRules.js:136`, `supabase/migrations/20260508_buddy_match.sql:82` |
| D17 | C12 | Leaderboard: proposed opt-out. | Rulebook copy says everyone participates with no opt-outs. 07 marks the opt-out as a proposed change, so keep today's rule until decided. Decided 2 January 2027: a member may hide their name; members then see a letter, given afresh in each list, and the group's owner and admins still see the name (20270222997635). | `src/constants/wmtRules.js:74`, `src/constants/wmtRules.js:75` |
| D18 | C1 (DEC-21) | Every day on which ticking is blocked counts as a missed day. | Not found as an explicit rule. A blocked member can't tick, so the day usually closes under 80%, but a fee-blocked day with leave or a free day would not. Needs an explicit rule in the D-03 day engine. | `supabase/migrations/20260801120000_member_task_timezones.sql:171` |

## C1. The daily loop

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| Ticks saved durably with a mutation ID; retries never double-count | `supabase/migrations/20260716150000_durable_checkin_mutations.sql:10`, `supabase/migrations/20260801120000_member_task_timezones.sql:171` | Matches | not checked |
| A tick made before the cutoff can sync for up to 14 days (DEC-22) | `supabase/migrations/20260726010000_extend_offline_checkin_sync_window.sql:108`, `src/utils/offlineSyncQueue.js:584` | Matches again since SYNC-LATER (27 Dec 2026; AUD-01 had made it 2 hours): up to 14 days after the day's lock | `supabase/tests/database/sync_later.test.sql` |
| A day changed after it closed is flagged to admins and corrected with reversing ledger rows | none | New in v2 | not checked |
| Cutoff 11pm in the member's own time zone, default Africa/Lagos | `src/constants/app.js:66`, `src/utils/date.js:4`, `src/utils/date.js:21`, `supabase/migrations/20260801223000_fix_timezone_status_sync_regression.sql:1` | Matches | not checked |
| 9am and 72-hour deadlines on the member's own clock | `supabase/migrations/20261026120000_fix_member_buddy_penalty_visibility.sql:60`, `:76` | Differs (D1) | not checked |
| Time zone change starts the next day, at most once in 30 days, logged | none | New in v2 (DEC-19) | not checked |
| Copy says "11pm your time" | `src/constants/wmtRules.js:33` | Differs (D15) | not checked |
| Scored on tasks active that date: 100% perfect, 80%+ on track, under 80% a miss | `supabase/migrations/20260424_reduce_disk_io_hotspots.sql:144`, `src/constants/wmtRules.js:36` | Matches | not checked |
| A missed non-negotiable fails the day | `supabase/migrations/20260424_reduce_disk_io_hotspots.sql:144` | Matches | not checked |
| Coins +1 at 80%, +3 at 100%, never stacked | `supabase/migrations/20260616_coin_rule_adjustments.sql:77`, `:78`, `:90` | Matches | not checked |
| Buddy gets +1 when the member hits 100% | `supabase/migrations/20260616_coin_rule_adjustments.sql:104` | Matches (see D11) | not checked |
| XP alongside coins | none | New in v2 | not checked |
| 5 to 10 daily actions; launchpad 3 to 5 | `src/constants/wmtRules.js:33`, `src/constants/growth.js:1` | Not in code (D14) | not checked |
| Leave days and free days pause tasks; streak protected | `supabase/migrations/20260424_reduce_disk_io_hotspots.sql:144`, `supabase/migrations/20260515_task_pauses_and_free_days.sql:705` | Matches | not checked |
| Members can pause single tasks | `src/utils/data/appData.js:275`, `src/utils/date.js:223` | Matches | not checked |
| Free days in an admin list with reason and log | `src/utils/date.js:3` | Differs (D2) | not checked |
| Ticking blocked by overdue penalties | `supabase/migrations/20260801120000_member_task_timezones.sql:171`, `src/hooks/useAppController.js:2369`, `src/utils/penalties.js:82` | Matches | not checked |
| Ticking blocked by unpaid fee from the 5th | `src/constants/app.js:71`, `src/utils/membership.js:60`, `src/App.jsx:575` | Matches today; changes in v2 (D8) | not checked |
| Ticking blocked when inactive | `src/utils/errors.js:9`, `src/App.jsx:523` | Matches | not checked |
| Every blocked day counts as a missed day | `supabase/migrations/20260801120000_member_task_timezones.sql:171` | Differs (D18) | not checked |
| Admin can correct a member's day, logged | `supabase/migrations/20260516_admin_audit_and_correction_rpcs.sql:92` | Matches | not checked |
| Day-close job every 15 minutes | none | New in v2 | not checked |

## C2. The one card

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| One slot, priority order, one action and "Later" | none | New in v2 | not checked |
| At most one full-screen popup per visit | `src/App.jsx:59`, `src/App.jsx:98` (today several popups exist: perfect day, buddy health check, membership, goal edit) | New in v2 | not checked |

## C3. Prayer times and the arc

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| City and method; Aladhan times cached daily; arc from Fajr to the lock; Lagos fallback | none | New in v2 | not checked |

## C4. Close your day

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| Journal entries private by default | `src/utils/data/journal.js:65`, `supabase/migrations/20261004120000_muhasabah_journal.sql:49` | Matches | not checked |
| Share an entry with buddy or PIP mentor | `src/utils/data/journal.js:174`, `src/utils/data/journal.js:185` | Matches | not checked |
| Gratitude line | `src/utils/data/journal.js:153` | Matches (field exists; gratitude streak not found) | not checked |
| Card from 8pm, mood, 60-second reflection, share with family toggle | none | New in v2 | not checked |

## C5. A missed day

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| Opens when the day closes under 80% or a non-negotiable is missed, with no leave, free day or pardon | `supabase/migrations/20260424_reduce_disk_io_hotspots.sql:144`, `supabase/migrations/20261026120000_fix_member_buddy_penalty_visibility.sql:59` | Matches | not checked |
| Own reflection voice note, 5 minutes, by 9am next day | `supabase/migrations/20261026120000_fix_member_buddy_penalty_visibility.sql:59`, `:60` | Matches on amount; clock differs (D1) | not checked |
| Buddy voice note, 2 minutes, by 9am next day; primary buddy only | `supabase/migrations/20261026120000_fix_member_buddy_penalty_visibility.sql:90`, `:91`, `supabase/migrations/20261028120000_support_buddies.sql:4` | Matches on amount; clock differs (D1) | not checked |
| ₦5,000 donation by 11pm three days after the miss; no extensions | `supabase/migrations/20261026120000_fix_member_buddy_penalty_visibility.sql:74`, `:76`, `src/constants/wmtRules.js:98` | Matches on amount; clock differs (D1). Replaced on extensions by Dec-52, next row | not checked |
| Ask for more time on a donation or a renewal, before the deadline, with a reason; only the Space owner decides and picks the date; voice notes can't be extended (Dec-52) | none | New in v2 (D-20) | not checked |
| Admin confirms each one | `supabase/migrations/20260516_admin_audit_and_correction_rpcs.sql:215`, `:268` | Matches | not checked |
| Bail-outs: 100 coins own voice note, 50 coins donation, none for buddy notes | `supabase/migrations/20260616_coin_rule_adjustments.sql:144`, `:147`, `:150`, `src/utils/coins.js:17` | Matches | not checked |
| Ticking blocked while any obligation is overdue | `supabase/migrations/20260801120000_member_task_timezones.sql:171` | Matches | not checked |
| Always both voice note and donation; no other penalty types | `src/constants/app.js:19` | Differs (D5) | not checked |
| Voice notes recorded in the app; Donated for missed days; 7am, 8am and 6-hour reminders | none | New in v2 | not checked |

## C6. Leave, pardons, comeback mode and support plans

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| Leave: +1 a month from July 2026 or cohort month; carry 1; max 2 | `supabase/migrations/20260627_monthly_leave_feature.sql:1`, `:60` | Matches | not checked |
| Leave booked a day ahead, current or next month, cancel only before the day | `supabase/migrations/20260627_monthly_leave_feature.sql:170`, `:227` | Matches | not checked |
| Only the current buddy requests a pardon, never the member | `supabase/migrations/20260621_fixed_pardon_review_panel.sql:39` | Matches | not checked |
| Pardon costs the buddy 10 coins | `supabase/migrations/20261106120000_fix_buddy_pardon_active_panel.sql:82` | Matches | not checked |
| At least 3 active reviewers; strict majority | `supabase/migrations/20261106120000_fix_buddy_pardon_active_panel.sql:73`, `supabase/migrations/20260507_buddy_sponsored_pardons.sql:251` | Matches | not checked |
| Granted: refund 10 plus 5; rejected: no refund | `supabase/migrations/20260507_buddy_sponsored_pardons.sql:257`, `:258` | Matches | not checked |
| One request per date | `src/hooks/useAppController.js:2843` | Matches (browser check; database rule not confirmed) | not checked |
| Admins choose the panel | `supabase/migrations/20261106120000_fix_buddy_pardon_active_panel.sql:19` | Differs (D6) | not checked |
| Comeback: 3 days, up to 3 focus tasks, no change to scoring | `src/constants/growth.js:30`, `src/constants/growth.js:31`, `supabase/migrations/20260628120000_august_growth_features.sql:597` | Matches | not checked |
| Support plan and PIP mentor workspace | `supabase/migrations/20260819120000_member_support_system.sql:1648`, `supabase/migrations/20260821220000_pip_mentor_workspace.sql:78` | Matches | not checked |
| Early-exit charge | `src/constants/wmtRules.js:135` | Not in code (D13) | not checked |
| Pause: once in 6 months, 7 to 30 days | none | New in v2 (DEC-24) | not checked |

## C7. Goals and the month cycle

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| Vague goals are rejected | `src/constants/wmtRules.js:52` | Not in code (rulebook copy) | not checked |
| Edit window noon last day to noon on the 1st; last-day edits start next day | `src/utils/date.js:155`, `src/utils/date.js:168` | Matches on times; clock differs (D9) | not checked |
| Goal edits keep earlier versions; duplicate commits deduplicated | `supabase/migrations/20260801235000_harden_goal_commits_against_duplicates.sql:1` | Matches | not checked |
| Month end and carry-over screens | `src/App.jsx:16`, `src/App.jsx:28` | Matches (replaced by Plan and Review in v2) | not checked |
| Non-monetary month-end consequence agreed at the start of the month | `src/constants/wmtRules.js:60`, `src/constants/wmtRules.js:62` | Not in code (rulebook copy) | not checked |
| Weekly review: four questions | `src/components/screens/WeeklyReviewScreen.jsx:48`, `:51` | Matches | not checked |
| Plan / Live / Review / Year / Archive layout | none | New in v2 | not checked |

## C8. Buddies and Buddy Families

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| One buddy; shared liability (2-minute note when the buddy misses) | `supabase/migrations/20260403_normalize_wmt_schema.sql:81`, `supabase/migrations/20261026120000_fix_member_buddy_penalty_visibility.sql:90` | Matches | not checked |
| Buddy Match: gender preference, requests expire after 72 hours | `supabase/migrations/20260508_buddy_match.sql:33`, `:58`, `:267` | Matches | not checked |
| Buddies always same gender (DEC-25) | `supabase/migrations/20260508_buddy_match.sql:33` (preference defaults to same gender but is a preference) | New in v2 (enforced rule) | not checked |
| Nudges: 3 a day, 2 hours apart | `src/constants/app.js:68`, `src/constants/app.js:69` | Matches (browser constant; server check not confirmed) | not checked |
| Families of 10 | `supabase/migrations/20261027120000_wmt_family.sql:80` | Differs (D3) | not checked |
| Family sees everything | `supabase/migrations/20261027120000_wmt_family.sql:34` | Differs (D4) | not checked |
| Support buddies never owe a voice note | `supabase/migrations/20261028120000_support_buddies.sql:4`, `:10` | Matches | not checked |
| Family thread, family target, quiet-member alert, separate consent screen | none | New in v2 | not checked |

## C9. Community

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| Rant feed: comments (1 to 1000 characters), reposts, voice rants (max 300 s), permalinks, reports | `supabase/migrations/20260523_rant_feed.sql:166`, `src/utils/rantAudio.js:2`, `src/utils/rant.js:140` | Matches | not checked |
| Du'a wall: anonymous; "I prayed" can be tapped again on later days | `supabase/migrations/20260515_dua_wall.sql:51`, `supabase/migrations/20261014120000_repeatable_dua_prayers.sql:67` | Matches | not checked |
| Wall of Wins and Good Deed Wall with reactions, comments, reports | `supabase/migrations/20260627_community_notifications_and_win_engagement.sql:316` | Matches | not checked |
| Community moment: one prompt per session, chosen on the server | `supabase/migrations/20261014143000_fix_community_moment_session_conflict.sql:25`, `src/utils/communityMomentCopy.js:85` | Matches (unsafe-rant filter not confirmed) | not checked |
| One tab, tinted cards, one reaction each, family-only posts | none | New in v2 | not checked |

## C10. XP, belts, coins and the shop

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| XP table, caps, ledger, no XP while overdue, backfill | none | New in v2 (DEC-13) | not checked |
| Belts by XP | `supabase/migrations/20260701090000_automatic_belt_progression.sql:164`, `:192`, `:312` | Differs (D7) | not checked |
| Coins: +1, +3, buddy +1; spend 100, 50, 10 (+5 refund) | `supabase/migrations/20260616_coin_rule_adjustments.sql:77`, `:78`, `:104`, `:147`, `:150`, `supabase/migrations/20261106120000_fix_buddy_pardon_active_panel.sql:82`, `supabase/migrations/20260507_buddy_sponsored_pardons.sql:258` | Matches | not checked |
| Transfers to other active members | `supabase/migrations/20260616_coin_transfers.sql:59`, `:78` | Matches | not checked |
| Every change is a row in coin_transactions | `supabase/migrations/20260416_coin_system.sql:5`, `:38` | Matches | not checked |
| Coin limits (50 a month, earned-only bail-outs, no transfers while overdue) | `supabase/migrations/20260616_coin_transfers.sql:51`, `:78` | Differs (D10) | not checked |
| Buddy +1 once a day per member, buddy on record at the cutoff | `supabase/migrations/20260616_coin_rule_adjustments.sql:104` | Differs (D11) | not checked |

## C11. Medals and certificates

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| Medals, medal case, certificates with /verify/:code | none (no certificate code found) | New in v2 | not checked |

## C12. Side quests, seasons and leaderboards

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| One side quest a month, decided at the start, everyone participates, no opt-outs | `src/constants/wmtRules.js:73`, `:74`, `:75` | Not in code (rulebook copy) | not checked |
| Steps Challenge team leaderboard | `supabase/migrations/20261001090000_october_steps_team_leaderboard.sql:199`, `:384` | Matches | not checked |
| Leaderboard ranks active members | `src/App.jsx:25` | Matches | not checked |
| Seasons layout, families by average, nobody shown at the bottom | none | New in v2 | not checked |
| Hide name on individual leaderboards | none | Proposed change (D17) | not checked |

## C13. Notifications

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| Push categories and preferences; push subscriptions | `src/utils/notifications.js:9`, `src/utils/notifications.js:22`, `src/utils/data/appData.js:899` | Matches | not checked |
| Default schedule, quiet hours, max 4 a day | `supabase/functions/push-cron/index.ts:140`, `:146` | Differs (D12) | not checked |
| Bell, grouped inbox, WhatsApp opt-in with budget | none | New in v2 | not checked |

## C14. Weekly story and month recap

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| Four weekly review questions kept as the last cards | `src/components/screens/WeeklyReviewScreen.jsx:48`, `:51` | Matches | not checked |
| Sunday 6pm story, five cards | none | New in v2 | not checked |

## C15. Qur'an

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| Opt-in hifdh circle, separate from goals, penalties, coins, belts and scoring | `supabase/migrations/20260703120000_quran_memorisation_circle.sql:4` | Matches | not checked |
| Flexible units, memorised portions, ratings, revision bank | `supabase/migrations/20260719120000_quran_structured_progress.sql:254` | Matches | not checked |
| Facilitators, deputies and recitation checkers | `supabase/migrations/20260704190000_quran_retention_and_checker_roles.sql:134` | Matches | not checked |
| Reader, Open Mushaf, translations and tafsir | none | New in v2 | not checked |

## C16. Learn (courses)

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| Study Days 1 to 7 matching weekly frequency | `supabase/migrations/20260824120000_wmt_courses.sql:1253` | Matches | not checked |
| Met at 80%; below standard after due time; excused for leave or provider breaks | `supabase/migrations/20260824120000_wmt_courses.sql:1599`, `src/utils/courses.js:194` | Matches | not checked |
| Course misses never create WMT penalties | `supabase/migrations/20260824120000_wmt_courses.sql:2794` | Matches | not checked |
| Planning 7 days back and 21 ahead | `supabase/migrations/20260824120000_wmt_courses.sql:903` | Matches | not checked |

## C17. Money

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| User-owned accounts and transactions, RLS-protected | `supabase/migrations/20260423_financial_tracker.sql:16` | Matches | not checked |
| Opens on the latest month with transactions | `src/utils/data/financeData.js:49` (opens on the selected month, default current) | New in v2 (old-app fix P0-04 not made) | not checked |
| Sadaqah Jar removed | none (no Sadaqah Jar code found) | Matches (nothing to remove) | not checked |
| Zakat check with nisab source; Donated for missed days | none | New in v2 | not checked |

## C18. You, profile and settings

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| Profile, this week, belt journey by XP, medals, Space switcher | none | New in v2 | not checked |
| Data download and delete account in Settings | none in the member app (export is an admin screen today) | New in v2 | not checked |

## C19. Membership and payments

| Rule | Enforced in | Status | Production |
|---|---|---|---|
| ₦5,000 monthly administrative fee, separate from donations | `src/constants/app.js:70`, `src/constants/wmtRules.js:122`, `src/constants/wmtRules.js:124` | Matches | not checked |
| 10-day trial from the first check-in | `src/constants/app.js:73`, `src/utils/membership.js:83`, `supabase/migrations/20261124150000_wmt_2027_signup.sql:7` | Matches | not checked |
| Unpaid fee blocks ticking from the 5th | `src/constants/app.js:71`, `src/utils/membership.js:60` | Matches today; replaced in v2 (D8) | not checked |
| Payments confirmed by hand | `src/utils/data/membershipPayments.js:27`, `src/utils/data/membershipPayments.js:49` | Matches today; replaced in v2 | not checked |
| Paystack, renewal on own date, 5 days' grace, owner-only manual mark paid | none | New in v2 (DEC-20) | not checked |

### Database rollout: expand before deployment, contract later

Keep the previous app compatible through a verified rollback window. A PR preview is not eligible for promotion until its public smoke gate is green. See [deployment safety and rollback](../runbooks/deployment-safety.md) for ownership and evidence.

**Checked on every PR that touches a migration (F-13):** the "F-13 old app against the new schema" workflow applies the PR's migrations to a fresh local database and holds **main's** app against them (`scripts/schema-compat/check.mjs`). It fails when anything main's app uses is gone or no longer accepts what the app sends: an RPC dropped, an argument removed or newly required, execute revoked, or a table, column or column grant gone. Main's app is the one a Pages rollback would put back. The PR's own app is held against them in the same way, on every PR that touches `src/`, so a table, column or function that doesn't exist fails there and not in front of a member.

- **Expand:** add the new function, argument (with a default) or column, and keep the old one working. The check passes.
- **Contract:** only after a release in which no live app uses the old piece. List each deliberate break in `docs/engineering/contract-steps.json` as `{ "kind": "rpc" | "table", "name": "...", "problem": "optional words from the failure", "reason": "...", "pr": 123 }`. The check reports it, the Reviewer approves it, and the entry is removed once the contract PR has merged.
