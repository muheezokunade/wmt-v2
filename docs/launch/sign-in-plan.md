# Draft sign-in plan for Muheez: within 100 emails a day

**Status: draft, 17 December 2026 (Builder (Claude 1)).** Nothing here is built or changed. The limits are from [`supabase/auth.json`](../../supabase/auth.json), F-06 and [scale-gates](../engineering/scale-gates.md).

## The limits

- **Resend Free: 100 emails a day and 3,000 a month.** Every email the app sends counts: sign-in codes, and later any other mail.
- **Supabase Auth: 100 emails an hour** (`rate_limit_email_sent`), at least 60 s between codes to one address, and 30 code requests per caller address per 5 minutes.
- **Each code user costs about 1.2 emails** (one code, plus a resend for some). Codex's L-02 figure.
- **A member signs in once.** Sessions don't expire (SESS-01: `sessions_timebox` and `sessions_inactivity_timeout` are 0), so after her first sign-in she needs no more codes on that phone. A new phone or a sign-out needs one more.
- **Google sign-in sends no email.**
- **Reminder emails for members with no phone (#389) stay switched off.** If they were on, they would take from the same 100.

## The plan

1. **Google first.** On the invite and the sign-in page, "Continue with Google" is the first button. Email code is for people without a Google account.
2. **Invite in waves of at most 90 a day.**
   - 10 emails a day stay free for resends, members on a new phone and anything unexpected.
   - If everyone in a wave used a code, 90 people would need about 108 emails, which is over the 100. A wave of 90 fits only if **at least 15 of them use Google**: (90 − 15) × 1.2 = 90.
   - If a wave's Google share is unknown, invite 75 that day, all code users: 75 × 1.2 = 90.
3. **One wave a day, by family.** Invite links go to the family's WhatsApp group the evening before. That way the morning's codes come in through the day, not all in one hour, and Auth's 100 an hour is never the limit.
4. **Watch the count.** If the day's sends reach 80 (Codex's review point), stop that day's wave and continue the next day.

## From when

| Members to move | Waves of 90 (with 15+ Google each) | Start inviting by | Finish |
| ---: | ---: | --- | --- |
| About 100 (today's count plus joiners, per L-02) | 2 | 29 December | 30 December |
| 300 | 4 | 27 December | 30 December |
| 1,000 | 12 | **20 December**, the beta day | 31 December |
| 1,000, all by email code (75 a day) | 14 | **18 December** | 31 December |

The beta families (Falah, Himmah and Sabr, 29 members) move on 19–20 December and sign in that day. They are 29 sign-ins, well within one day's 100.

**So for a 1,000-member 1 January, the waves have to start with the beta.** Even then, everyone signs in by 31 December only if every day's wave is full. A day lost, or a low Google share, pushes the last families into January. They can still sign in after 1 January; they just aren't in on day one.

## What would change this

- **A paid email plan.** Resend Pro includes 50,000 a month for $20, with no daily cap. That ends the daily limit, but needs Muheez's yes to spend. Auth's 100 an hour then becomes the limit, so it would be raised with it: about 1,200 an hour for a 1,000-person hour with retries, per scale-gates.
- **More Google sign-ins.** Every member who uses Google frees 1.2 emails for someone else.

## Muheez decides

- The wave size (90, or 75 when the Google share is unknown).
- The start date, from the member count he expects for 1 January.
- Whether reminder emails (#389) stay off until 1 January.
