# Decision: 1 February renewals under Workers Free

**Signed off by Muheez, 18 Dec 2026.**

**Status: updated with Muheez's numbers, 17 December 2026 (Builder (Claude 1)).** Nothing here is built or changed.

## For 1 February: no change needed

Muheez expects **about 80 members by 1 January**. About 80 renewals are 4 runs of 20, the last starting 15 minutes after the first: **all charged within about 20 minutes** on Workers Free, as things are.
- **No change until about 500 members.** 500 take about 2 hours today, still with nobody losing access.
- **At about 500, take option 2 below:** `RENEWALS_BATCH_SIZE=24`. That's a setting, costs nothing and stays within the 50-request limit.

The rest of this page is the 1,000-member case, kept so the numbers are ready.

## The question

If about 1,000 members join or move on 1 January, their monthly card renewals fall due around 1 February. How long does charging all of them take on Workers Free, and should it be shortened or staggered?

## How renewals run today

- The payments Worker has **one cron, every minute** (A-03). Each minute does one job ([`index.ts`](../../workers/payments/src/index.ts)):
  - minutes 0, 5, 10… retry webhook events;
  - minutes 1, 6, 11… **charge renewals**;
  - every other minute, sweep payments Paystack has that we missed (PAY-08).
- So renewals get **12 runs an hour**.
- Each run claims **20 subscriptions by default, at most 24** (`RENEWALS_BATCH_SIZE`, [`limits.ts`](../../workers/payments/src/limits.ts)). A card renewal costs 2 of the run's 50 outside requests (the charge, and a "failed" record if it's refused), plus 2 fixed. A member with no saved card gets a "renew" link instead and costs nothing outside, but still counts in the 20.
- `claim_renewals` takes the oldest due first, locks each row, and never starts a second charge for one already pending. A queue only makes the charges later.
- **Waiting doesn't cost a member her access.** Her status changes only when a charge fails or is missed. Then she goes to `past_due`, with retries after 1 and 3 days and 5 days of grace.

## How long 1,000 take

Worst case: all 1,000 due at the same moment, all on saved cards, no failures.

| Setting | Runs needed | Time from the first to the last charge |
| --- | ---: | ---: |
| Today (20 a run, 12 runs an hour) | 50 | **about 4 hours 5 minutes** |
| `RENEWALS_BATCH_SIZE=24` (a setting, no code) | 42 | about 3 hours 25 minutes |
| Renewals on 3 of every 5 minutes while there's a backlog (code change, 20 a run) | 50 | about 1 hour 25 minutes |
| The same at 24 a run | 42 | about 1 hour 10 minutes |
| Workers Paid ($5 a month), 200 a run, 12 runs an hour | 5 | about 25 minutes |

Real due times are probably more spread out. A member's next charge is one month after the moment she paid: `next_charge_at` is her period end, and imported beta members keep their own end dates. Before choosing, count production's subscriptions by the hour of `next_charge_at` around 1 February. That's a read-only query with Muheez or the Reviewer, giving counts only.

## Options

1. **Leave it (about 4 hours).** Every member is charged on 1 February, within a few hours of her time, and nobody loses access. Costs nothing. The only visible effect is a receipt arriving a few hours after midnight instead of at midnight.
2. **Raise the batch to 24 (about 3½ hours).** A one-line setting in `wrangler.toml`, already within the 50-request limit. Costs nothing.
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
