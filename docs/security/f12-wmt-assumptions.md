# F-12: WMT-only assumptions in product paths (#265)

Every place an active product path assumed the WMT Space or hard-coded WMT's rules, and what
happened to it. "Active" means called by the app, a Worker or a scheduled job today. One-off data
migrations (the old-app import and cutover) run once against WMT by design and are listed last.
The list was made from the current definition of each function (the last migration that defines
it) on 13 Dec 2026.

## Removed in F-12 (`20270221115000_f12_wmt_assumptions.sql`)

| Where | Was | Now |
|---|---|---|
| `public.register_website_season` (registration Worker) | Space looked up by `slug = 'wmt'`; only season `'2027'` accepted | Goes to the one active Space whose `space_settings.open_seasons` has the season. Two Spaces with the same season open is refused. WMT keeps `{2027}`. |
| `public.wrapped` (year Wrapped) | Belts (and XP rows with no day) dated in Lagos | Dated in the member's own zone for that Space (`private.member_time_zone`). New XP rows already get the member's date when written, so belts were the visible case. |

## Removed elsewhere

| Where | Was | Fixed in |
|---|---|---|
| `private.post_family_prompts` | Lagos "today", one run at 07:00 UTC | F-20 part 1, PR #308 |

## Waiting on the payments lane (asked on #27, 13 Dec)

| Where | Assumption |
|---|---|
| `private.renewal_reminders` | "₦" in the text and a Lagos date in the dedupe key, whatever the plan's currency |
| `private.trial_payments` | "₦" in the text |
| `private.plan_from_settings` | Fires only on update, so a Space added after launch gets no membership plan and checkout raises `no_plan` |
| `public.claim_renewals` | Lagos date in the dedupe key |
| `public.begin_card_update` | ₦50 (5000 kobo) and `NGN` for the card check |
| `public.reconcile_payments` | `NGN` default when parsing Paystack data |
| Payments Worker | One `PAYSTACK_SECRET_KEY` per environment: every Space's money goes to one Paystack account (a product decision, not a bug) |

## Kept, with the reason

| Where | Assumption | Why it stays |
|---|---|---|
| `profiles.time_zone` default and `private.profile_time_zone` fallback | `Africa/Lagos` | A person's own zone, not a Space rule. Members set it in Settings. A new Space's members can be defaulted from the Space's zone when signup is per-Space (follow-up). |
| `private.space_today` and `private.lock_at` fallbacks | Lagos, 23:00 | Used only when a Space has no settings row. Every Space is created with one. |
| `space_settings` column defaults | WMT's values | Defaults for a new row. Each Space sets its own. |
| `src/routes/tabs/You.tsx:68` | Shows "WMT" for "We Move Tomorrow" | A display shortening for one name. Other Spaces show their own name. |
| `src/routes/website/*`, `src/routes/public/Terms.tsx` | WMT's public website and terms | They are WMT's own site, not the app. |
| `public.reconcile_payments` (AUD-06) | Money on Paystack with no payment of ours goes in WMT's report | Every Space's money goes to WMT's one Paystack account (Dec-55), and nobody else could look into it |
| CORS origins, VAPID subject, `wmt_` payment references | WMT domains and prefix | Platform identifiers, the same for every Space. |

## Still fixed numbers (a new Space can't change them without code)

These are rules the platform doesn't make configurable yet. They're behaviour every Space shares
today, so they aren't per-Space bugs. Each is a candidate for `space_settings` when a second Space
needs a different value:

- Coins: +3/+1 per day and +1 buddy coin (`close_member_day`), 10-coin pardon (+15 back if granted), 100/50 coins to bail out a missed-day item, 7-day pardon expiry.
- Leave carry-over capped at 1 (`leave_left`). Pauses of 7 to 30 days, once in 6 months (`book_pause`).
- Nudge windows of 05:30–09:00 and 20:00–21:00, lock minus 1 hour, donation reminder 6 hours ahead (`queue_due_notifications`).
- Goal window opens at noon (`goal_window_open`).
- Renewal grace of 5 days with retries at +1 and +3 days, and trial reminder 3 days before the end.
- Rule text written into screens: `Grace.tsx`, `Welcome.tsx`, `InstallCard.tsx`, `Membership.tsx` (₦ amounts, 11pm, 9am, 80%, 10-day trial). The text should come from the Space's settings when those settings exist.
- ₦ formatting in `src/lib/membership.ts`, `money.ts`, `missed.ts`, `missedDonations.ts` and `adminPayments.ts`.

## One-off data migrations (justified)

They run once, against WMT, during setup or the old-app import:

- `20261201170000_wmt_space.sql`: creates the WMT Space and its settings.
- `20261207090000_payments.sql:250`: seeds WMT's first plan.
- `20261221090000_built_in_salah.sql:17`: turns on built-in salah for WMT.
- The `migration.*` import functions: `run_steps`, `run_records_steps`, `run_history_steps`, `run_history_kept_belts`, `run_grace`, `run_old_streaks`, `run_rants`, `rerun_beta_payments`, and the `mark_old_app_member` trigger.
