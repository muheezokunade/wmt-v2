# The WMT Space: rules and where each one lives

F-10 seeds the WMT Space (`slug = 'wmt'`). The values come from 07 App Spec Part C, and 01 Engineering Design 5.4 decides what is a Space setting.

- **Seed:** `supabase/migrations/20261201170000_wmt_space.sql`
- **Test:** `supabase/tests/database/03_wmt_space.test.sql`. CI fails if the row drifts from this table.

## In `space_settings` (the owner can change these; changes apply from the next day, D-03)

| Rule (07) | Column | WMT value |
| --- | --- | --- |
| C1, DEC-19: cutoff and deadlines run on each member's own clock | `use_member_time_zone` | `true` |
| C1, DEC-19: default zone | `default_time_zone` | `Africa/Lagos` |
| C1: cutoff 11pm, member's time | `lock_time` | `23:00` |
| C1: 80% or more is on track | `daily_standard_pct` | `80` |
| C1: missing a non-negotiable fails the day | `non_negotiable_miss_is_missed_day` | `true` |
| C1, DEC-21: every day ticking is blocked counts as missed | `blocked_day_is_missed` | `true` |
| C5: reflection voice note after a miss | `miss_reflection_note` | `true` |
| C5: reflection at least 5 minutes | `reflection_note_min_seconds` | `300` |
| C5: buddy voice note after a miss | `miss_buddy_note` | `true` |
| C5: buddy note at least 2 minutes | `buddy_note_min_seconds` | `120` |
| C5: both notes due by 9am, member's time | `miss_notes_due_time` | `09:00` |
| C5: NGN 5,000 donation | `miss_pledge_kobo` | `500000` |
| C5: donation by 11pm three days later (72 hours after the cutoff) | `miss_pledge_due_hours` | `72` |
| C6: one leave credit a month | `leave_credits_per_month` | `1` |
| C6: one unused credit carries, so at most 2 | `leave_credits_max` | `2` |
| C6: buddy stand-in pardon | `standin_pardon` | `true` |
| C19: NGN 5,000 a month | `membership_fee_kobo` | `500000` |
| C19: 10-day free trial | `trial_days` | `10` |
| 01 5.4: all modules on | `module_*` (7 columns) | all `true` |

## Not Space settings: fixed by the platform or built in another task

01 Engineering Design 5.4 fixes the coin amounts for every Space, so coins stay comparable between Spaces.

| Rule (07) | Value | Where it will live |
| --- | --- | --- |
| C1, C10: coins for the day | +1 for 80%, +3 for 100% (they don't stack); the buddy gets +1 when the member hits 100% | Platform reward rules, D-03 |
| C10: XP for the day | 10 on track, 20 perfect | `reward_rules`, D-03 and G-03 |
| C5: bail-outs | 100 coins for your own voice note, 50 for the donation, never for buddy notes | D-05 |
| C6: stand-in pardon cost | 10 coins, refunded with +5 if granted; strict majority of a panel of at least 3 (DEC-18) | D-06 |
| C6: leave booking | At least a day ahead, current or next month only | D-06 |
| C6, DEC-24: pause | Once in 6 months, 7 to 30 days | D-06 |
| C1, DEC-22: late offline ticks | Accepted up to 2 hours after the cutoff if made before it (AUD-01, was 14 days); older days only through I slept off | D-03, AUD-01 |
| C1, DEC-19: time zone change | Applies from the next day, at most once in 30 days, logged | D-12 |
| C1, DEC-17: free days | List kept by admins | D-12 |
| C19, DEC-20: payment | Asked from day 8; paying before or in the free days keeps them, and the first month starts when they end; renews on that date; 5 days' grace | PAY-* |
| C10, DEC-10: referral | 50 coins once the friend finishes the trial and makes a first full-member payment | G-* |
| C6: leaving | Free on every plan. Access runs to the end of the paid period, and nothing is refunded. Muheez removed DEC-23's early-exit charge on 22 Dec 2026 | NO-EXIT-CHARGE, PAY-06 |

## Not seeded

- **The WMT owner.** It needs Muheez's account id, which differs between staging and production. It is set after he signs in to each project (production checklist).
- **Branding.** Name and logo are the official WMT files in the app; the per-Space accent colour comes with Spaces for other groups (DEC-03, DEC-05).
