# Decision: 1 February renewals under Workers Free

**Signed off by Muheez, 18 Dec 2026.**

**Status: updated with Muheez's numbers, 17 December 2026 (Builder (Claude 1)). Run against the code on 22 December 2026 (Claude 8), below.** Nothing here is built or changed.

## Run on 22 December: 80 members, then 1,000

The real database functions (`main` with #745), on the Worker's real timetable, with made-up members on a local database. Everyone is on a saved card and due at the same moment, which is the worst case. One card in about ten is always refused. Paystack is not called, so its own answering time isn't in these figures.

| | 80 members | 1,000 members | 1,000 with `RENEWALS_BATCH_SIZE=23` |
| --- | ---: | ---: | ---: |
| Runs on 1 February | 4 | 50 | 44 |
| First charge to last | **15 minutes** | **4 hours 5 minutes** | 3 hours 35 minutes |
| Cards refused | 6 | 90 | 90 |
| Charged twice | 0 | 0 | 0 |
| Longest one claim took in the database | under 0.05 s | under 0.05 s | under 0.05 s |

- **For about 80 members the decision below still holds: change nothing.**
- **The most a run can take is now 23, not 24.** Each run also records that it ran (AUD-05), which uses one more of its 50 requests. A setting of 24 is safe: it is cut to 23 and logged.
- **Waiting in the queue changes nothing for a member.** They stay active and can tick until their card is tried.

### What a member sees when their card is refused

Say they were due at 9am on Monday 1 February:

| When | What happens | What they see |
| --- | --- | --- |
| 1 Feb, once the card is tried | First refusal | A notice: "Your membership payment didn't go through. Renew from Membership within 5 days to keep ticking." On Today: "Renew by Sat 6 Feb to keep ticking." Membership says "Payment due". They can still tick. |
| 2 Feb, from 9am | Tried again | Nothing new if it's refused. If it works, they're active again. |
| 4 Feb, from 9am | Tried for the last time | The same |
| 6 Feb, 9am | Five days are up | Ticking stops until they pay. Today and Membership both say so. |

They can pay from Membership at any point, with any card, and tick again straight away.

**Two things to know. Neither is changed here, because both are about messages to members:**
1. **They get one notice in the five days.** Nothing is sent on 5 February to say ticking stops tomorrow. Someone who misses the first notice and doesn't open the app finds out when they can't tick.
2. **The notice doesn't give the bank's reason.** If the bank wants a one-time code, trying the saved card again can't work, but the notice reads the same as for a card with no money on it. The reason is kept in the audit log.

## For 1 February: no change needed

Muheez expects **about 80 members by 1 January**. About 80 renewals are 4 runs of 20, the last starting 15 minutes after the first: **all charged within about 20 minutes** on Workers Free, as things are.
- **No change until about 500 members.** 500 take about 2 hours today, still with nobody losing access.
- **At about 500, take option 2 below:** `RENEWALS_BATCH_SIZE=23`. That's a setting, costs nothing and stays within the 50-request limit.

The rest of this page is the 1,000-member case, kept so the numbers are ready.

## The question

If about 1,000 members join or move on 1 January, their monthly card renewals fall due around 1 February. How long does charging all of them take on Workers Free, and should it be shortened or staggered?

## How renewals run today

- The payments Worker has **one cron, every minute** (A-03). Each minute does one job ([`index.ts`](../../workers/payments/src/index.ts)):
  - minutes 0, 5, 10… retry webhook events;
  - minutes 1, 6, 11… **charge renewals**;
  - every other minute, sweep payments Paystack has that we missed (PAY-08).
- So renewals get **12 runs an hour**.
- Each run claims **20 subscriptions by default, at most 23** (`RENEWALS_BATCH_SIZE`, [`limits.ts`](../../workers/payments/src/limits.ts)). A card renewal costs 2 of the run's 50 outside requests (the charge, and a "failed" record if it's refused), plus 3 fixed. A member with no saved card gets a "renew" link instead and costs nothing outside, but still counts in the 20.
- `claim_renewals` takes the oldest due first, locks each row, and never starts a second charge for one already pending. A queue only makes the charges later.
- **Waiting doesn't cost a member her access.** Her status changes only when a charge fails or is missed. Then she goes to `past_due`, with retries after 1 and 3 days and 5 days of grace.

## How long 1,000 take

Worst case: all 1,000 due at the same moment, all on saved cards, no failures.

| Setting | Runs needed | Time from the first to the last charge |
| --- | ---: | ---: |
| Today (20 a run, 12 runs an hour) | 50 | **about 4 hours 5 minutes** |
| `RENEWALS_BATCH_SIZE=23` (a setting, no code) | 44 | about 3 hours 35 minutes |
| Renewals on 3 of every 5 minutes while there's a backlog (code change, 20 a run) | 50 | about 1 hour 25 minutes |
| The same at 23 a run | 44 | about 1 hour 10 minutes |
| Workers Paid ($5 a month), 200 a run, 12 runs an hour | 5 | about 25 minutes |

Real due times are probably more spread out. A member's next charge is one month after the moment she paid: `next_charge_at` is her period end, and imported beta members keep their own end dates. Before choosing, count production's subscriptions by the hour of `next_charge_at` around 1 February. That's a read-only query with Muheez or the Reviewer, giving counts only.

## Options

1. **Leave it (about 4 hours).** Every member is charged on 1 February, within a few hours of her time, and nobody loses access. Costs nothing. The only visible effect is a receipt arriving a few hours after midnight instead of at midnight.
2. **Raise the batch to 23 (about 3½ hours).** A one-line setting in `wrangler.toml`, already within the 50-request limit. Costs nothing.
3. **Give renewals more minutes while there's a backlog (about 1½ hours).** A code change in `jobAt`: when renewals are waiting, they take 3 minutes in 5, and retries and the sweep keep one each.
   - The sweep must still run every few minutes, because it only looks at payments started 2 to 30 minutes ago.
   - Needs tests, and a drill on staging with synthetic members and Paystack's test mode.
4. **Stagger the due times.** Spread the 1 February renewals across the day, for example 4 slots of 250 at 00:00, 06:00, 12:00 and 18:00 Lagos, each draining in about an hour.
   - It changes when people are charged. A member in a later slot gets up to 18 hours more for the same fee, so it's Muheez's call on fairness.
   - Needs a migration and tests.
5. **Move the payments Worker to Workers Paid ($5 a month for the whole account).**
   - 10,000 outside requests and 30 s of CPU per cron run, against 50 and 10 ms today.
   - 1,000 renewals then fit in a few runs (about 25 minutes at 200 a run). The reminder sender's CPU problem (AUD-03) goes away too.
   - Needs Muheez's yes to spend, and a change to the budget in `limits.ts` and its tests.

## What isn't known yet

- **CPU per renewal run on Cloudflare.** It hasn't been measured. A renewal does no signing, so it should be far below the reminder sender's, but the 10 ms limit applies to every cron run. Measure it in the same staging drill as AUD-03.
- **Paystack's rate limit on `charge_authorization`.** It isn't published. A drain over hours is gentler than a burst; a burst (option 5) should be tried in test mode first.

## Recommendation

Nothing for 1 February at about 80 members. At about 500, option 2: it's free and a setting. Watch `payment_queue_age` in the `payments_job` logs on 1 February. Pick option 3 or 5 only if Muheez wants everyone charged within about an hour, or if AUD-03's numbers push the account to Workers Paid anyway.
