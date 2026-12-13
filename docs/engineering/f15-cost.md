# F-15 · Monthly budget and alert thresholds

**13 December 2026 · USD per month · Decision for beta**
Stay within existing allowances. If a limit is near, slow invitations and investigate usage. Muheez approves any spend. The [capacity plan](scale-gates.md) and [local rehearsal](https://github.com/muheezokunade/wmt-v2/pull/341) leave hosted capacity unproven.

| Incremental budget | What it buys | Condition |
|---|---|---|
| **$0** | Free staging and pre-transfer production. After the swap, one Micro replaces the retiring project on the existing paid organisation. | The existing $25 Pro subscription continues. Reuse its $10 compute credit where available. Keep Workers, Pages, email and monitoring within free limits. |
| **About $10** | One additional Micro for a full month while the credit is already used. | Muheez approved overlap before go-live (13:00 Lagos, #27). Confirm the transfer and retire the old project after verification. No second subscription assumed. |

**70% review points.** A-06 fails on database size at 350 MB Free or 5.6 GB Pro, and projected network traffic at 3.5 or 175 GB/month. Check actual cached and uncached egress separately in organisation Usage. Check these other limits manually until alerts are verified.

| Free service | Review at → limit | Response |
|---|---|---|
| [Supabase](https://supabase.com/pricing) | 35k → 50k MAU | Check shared allowances, IO and connection waits |
| [Workers](https://developers.cloudflare.com/workers/platform/pricing/) · [Pages](https://developers.cloudflare.com/pages/platform/limits/) | 70k → 100k requests/day, 7 → 10 ms CPU per HTTP request, 350 → 500 Pages builds/month | Inspect retries and preview churn |
| [Resend](https://resend.com/pricing) | 70 → 100/day, 2,100 → 3,000/month | Prefer Google and stagger codes. At 100/day, 1,000 first attempts need at least ten days |
| [R2 Standard](https://developers.cloudflare.com/r2/pricing/) | 7 → 10 GB-month, 0.7M → 1M Class A, 7M → 10M Class B | Check voice, proof and encrypted archive growth together |
| [Sentry](https://sentry.io/pricing/) · [UptimeRobot](https://uptimerobot.com/pricing/) | 3,500 → 5,000 errors/month, 35 → 50 monitors | Verify alert delivery and preserve payment errors |

### Paid alternatives if free limits are exceeded

Standalone comparison, including the Pro subscription once. Normal variable cost includes overages. High and abnormal multiply activity by 2 and 10, holding MAU and plan fixed. Unit costs assume two registered members per monthly active member. These are estimates before taxes and payment processing.

| MAU | Fixed | Variable | Normal | High | Abnormal | Normal / registered | Normal / MAU |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 55 | 0.00 | 55.00 | 55.09 | 56.20 | 0.0275 | 0.0550 |
| 5,000 | 100 | 0.52 | 100.52 | 101.20 | 128.80 | 0.0101 | 0.0201 |
| 10,000 | 100 | 1.20 | 101.20 | 102.59 | 229.77 | 0.0051 | 0.0101 |
| 50,000 | 150 | 28.80 | 178.80 | 279.77 | 1092.47 | 0.0018 | 0.0036 |
| 100,000 | 220 | 84.77 | 304.77 | 506.82 | 2135.82 | 0.0015 | 0.0030 |
| 1,000,000 | 320 | 4840.82 | 5160.82 | 7197.52 | 23491.12 | 0.0026 | 0.0052 |

**Assumptions.** Per active member, 300 Worker calls at 3 ms, 1.2 emails, 3 MB uncached traffic, 5 KB/day database growth and two 0.5 MB uploads monthly held for 90 days with 20 reads. Allow 120 backups at 25% of one month’s database growth each. At 1k that is 3 GB of files plus 4.5 GB backups, already above R2’s review point. Add prior history, starred files, staging and other account usage separately. Check actual compression. The [calculator](../../scripts/f15-budget.mjs) uses the announced $0.0185/GB-month R2 rate conservatively. Existing $0.015 subscriptions change on 15 March 2027.

**Fixed costs.** Pro $25 less $10 credit plus [compute](https://supabase.com/docs/guides/platform/compute-and-disk) from Small through XL, Workers $5 and Resend $20 or $90 from 100k MAU. Monitoring and [public standard CI runners](https://docs.github.com/en/billing/concepts/product-billing/github-actions) assume $0. PITR, domains, SMS and support upgrades excluded. Run `node scripts/f15-budget.mjs --detail` for each expense and unit cost.

**[Paystack Nigeria](https://paystack.com/pricing).** Domestic cards cost 1.5% plus ₦100, waived below ₦2,500 for the flat portion, capped at ₦2,000. At ₦5,000 that is ₦175 per successful payment or ₦175,000 for 1,000 payments. Keep NGN separate from USD.

**Owner check before expansion.** Muheez and Reviewer should verify the Supabase spend cap, Cloudflare usage notifications and account budgets, email limits and alert recipients. No billing setting or delivery has been verified by this model. A review threshold does not stop charges.
