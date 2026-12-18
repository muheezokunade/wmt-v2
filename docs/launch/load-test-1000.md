# AUD2-14: one WMT day for 1,000 members (load test)

The 18 Dec re-audit marked "Free-plan ceilings" as partly done, with "no 1,000-member load test yet". This is that
test, for the database side of one full day. Builder (Claude 1), 18 Dec 2026. Muheez assigned it.

**Run it:** `scripts/load/members-1000.sh [members]` against a local database built from `main`'s migrations. It
refuses any host but this machine. Everything happens in one transaction that is **rolled back**, so nothing is kept
and nothing is sent.

## The day it plays

1,000 synthetic members in one Space with WMT's rules: 80% standard, voice note and ₦5,000 pledge for a missed day,
I slept off on. Everyone is in Lagos, so **every lock is at the same moment (23:00)**, which is the worst case for the
day close. Each member has 5 actions, a reusable card and a monthly subscription that renews the next morning.

| Lagos time | What happens |
|---|---|
| 21:00 | 60% tick all 5 actions, 25% tick 4 of 5 (80%, met), 15% tick nothing (missed) |
| 22:05, 22:20, 22:35, 22:50 | the reminder queue, at its real times ("one hour to the lock" for anyone under 80%) |
| 23:00 | the lock, then the day-close job once a minute until every day is closed |
| next morning | renewal reminders (all 1,000 due within 36 hours), then all 1,000 renewals fall due at once |

## Results (1,000 members, 18 Dec, `main` at `aud2-14` branch point)

| Step | Database time | Rows | Note |
|---|---:|---:|---|
| Ticks (`set_task_done`, one at a time) | 12.7 s in all | 4,000 | **about 3 ms a tick**, slowest 7.4 ms |
| Reminder queue at 22:05 / 22:20 / 22:35 / 22:50 | 0.9 / 0.8 / 1.0 / 0.9 s | 81 / 69 / 81 / 69 | each run takes the next 500 members |
| "One hour to the lock" reminders | | 150 | **all 150 members under 80% got one**, the last at 22:20 |
| Day close, runs at 23:01 to 23:05 | 1.4 to 2.0 s a run | 200 a run | **every day closed by 23:05**; 23:06 found nothing left |
| Renewal reminders (one run) | 0.7 s | 1,000 | |
| Renewals claimed, 20 a run | 81 ms at most a run | 1,000 | **50 runs, so 50 minutes** at one run a minute |

Rows one day adds for 1,000 members: 1,000 day results, 300 missed-day items (150 missed days × note and pledge),
about 150 reminders, and, on a renewal day, 1,000 payments and their invoices.

With 100 members everything is about ten times quicker, and the day close needs the same one run per 200 members.

## What this means

1. **1,000 members fit, on the database side.** No step comes near its limit. The day close's run budget is 45
   seconds and its longest run took 2. The reminder queue's longest run took 1 second.
2. **The day close handles 200 members a minute.** With everyone locking at 23:00, 1,000 members' days are closed by
   23:05. It would be 25 minutes at 5,000 members. Nothing is lost while it catches up, only later.
3. **Reminders are checked in pages of 500 members** (AP-08). The queue runs 4 times an hour, so at 1,000 members
   everyone is checked twice in the last hour before the lock (here, by 22:20 at the latest). **Above about 2,000
   members**, a member would be checked less than once an hour, and the one-hour windows ("one hour to the lock",
   and the 8pm "still time today" nudge) could pass without her reminder. That's the first ceiling this test found,
   and it's far above 1 Jan's numbers. When WMT nears it, the queue can run more often or take bigger pages.
4. **Renewals: 20 a minute.** If every member renewed on the same day, 1,000 would take 50 minutes to claim. That's
   fine for one day. Renewals normally spread across the month by join date, so a real day has far fewer. This
   matches `docs/launch/renewals-1-feb.md` (no change needed until about 500 members renew together). The charge
   itself happens in the payments Worker, which this test doesn't time (below).

## What this test doesn't cover

- **Database time only, on a laptop-sized machine:** plain PostgreSQL 16 on 2 CPUs. Production runs PostgreSQL 17 on
  Supabase Pro, which should be at least as fast. Network round trips aren't included.
- **The Workers aren't timed:** not sending the pushes (#478 and the CPU limit), not charging cards through Paystack,
  and not the free plan's 10 ms CPU per run. Those are measured separately on staging.
- **No buddies or families.** Buddy notes would add up to one more missed-day item per missed day, and family prompts
  run hourly.
- **One Space and one time zone.** Spreading members across time zones spreads the day close out and makes it easier.
