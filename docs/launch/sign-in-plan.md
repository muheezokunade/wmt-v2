# Sign-in plan: within 100 emails a day

**Signed off by Muheez, 18 Dec 2026.**

**Status: updated with Muheez's numbers, 17 December 2026 (Builder (Claude 1)).** Nothing here is built or changed.

**26 December: the provider is now Brevo.** Since 24 December, Brevo sends the sign-in codes and service emails, on staging and production; Resend is kept as the way back ([record](../runbooks/brevo-steps.md)). The limits below are Brevo's. The waves below were worked out for Resend's 100 a day, so they're cautious now.

## For 1 January: one invite wave

Muheez expects **about 80 members by 1 January**. About 30 of them sign in during the beta (Falah, Himmah and Sabr, from 20 December). That leaves **about 50 new sign-ins** before 1 January.
- 50 people, all by email code, need about 60 emails (50 × 1.2). That's well inside one day's 100, with 40 to spare for resends and members on a new phone.
- So: **one invite wave, on any day after the beta starts**, Google first. Invite links go to the families' WhatsApp groups the evening before.
- Auth's 100 emails an hour is no limit at this size either.

The rest of this page is the plan for when membership grows, kept so the numbers are ready. Everything stays built for 1,000. The limits are from [`supabase/auth.json`](../../supabase/auth.json), F-06 and [scale-gates](../engineering/scale-gates.md).

## The limits

- **Brevo Free: 300 emails a day.** Every email the app sends counts: sign-in codes, and later any other mail. Past 300, Brevo holds emails and sends them later, so a code can arrive after it has expired, with no error in the app. The admin home and the watchdog warn from 210 people sent a code in 24 hours ([record](../runbooks/brevo-steps.md#the-limits)).
- **Supabase Auth: 250 emails an hour** (`rate_limit_email_sent` in [`supabase/auth.json`](../../supabase/auth.json)), at least 60 s between codes to one address, and 30 code requests per caller address per 5 minutes.
- **Each code user costs about 1.2 emails** (one code, plus a resend for some). Codex's L-02 figure.
- **A member signs in once.** Sessions don't expire (SESS-01: `sessions_timebox` and `sessions_inactivity_timeout` are 0), so after her first sign-in she needs no more codes on that phone. A new phone or a sign-out needs one more.
- **Google sign-in sends no email.**
- **Reminder emails for members with no phone (#389) stay switched off.** If they were on, they would take from the same 300.

## The plan

1. **Google first.** On the invite and the sign-in page, "Continue with Google" is the first button. Email code is for people without a Google account.
2. **Invite in waves of at most 90 a day.**
   - 10 emails a day stay free for resends, members on a new phone and anything unexpected.
   - If everyone in a wave used a code, 90 people would need about 108 emails, which is over the 100. A wave of 90 fits only if **at least 15 of them use Google**: (90 − 15) × 1.2 = 90.
   - If a wave's Google share is unknown, invite 75 that day, all code users: 75 × 1.2 = 90.
3. **One wave a day, by family.** Invite links go to the family's WhatsApp group the evening before. That way the morning's codes come in through the day, not all in one hour, and Auth's 100 an hour is never the limit.
4. **Watch the count.** If the day's sends reach 80 (Codex's review point), stop that day's wave and continue the next day.

## From when, at larger sizes

| Members to move | Waves of 90 (with 15+ Google each) | Start inviting by | Finish |
| ---: | ---: | --- | --- |
| About 50 new (Muheez's count for 1 January) | 1 | any day after 20 December | the same day |
| 300 | 4 | 27 December | 30 December |
| 1,000 | 12 | **20 December**, the beta day | 31 December |
| 1,000, all by email code (75 a day) | 14 | **18 December** | 31 December |

The beta families (Falah, Himmah and Sabr, 29 members) move on 19–20 December and sign in that day. They are 29 sign-ins, well within one day's 100.

**So for a 1,000-member 1 January, the waves have to start with the beta.** Even then, everyone signs in by 31 December only if every day's wave is full. A day lost, or a low Google share, pushes the last families into January. They can still sign in after 1 January; they just aren't in on day one.

## What would change this

- **Done: Brevo Free (24 December).** 300 emails a day, Auth's hourly limit 250, and the warning from 210 people ([record](../runbooks/brevo-steps.md)).
- **A paid email plan.** That would end the daily limit, but needs Muheez's yes to spend. Auth's 250 an hour then becomes the limit, so it would be raised with it: about 1,200 an hour for a 1,000-person hour with retries, per scale-gates.
- **More Google sign-ins.** Every member who uses Google frees 1.2 emails for someone else.

## Muheez decides

- The day of the one wave for the ~50 (any day after 20 December).
- Whether reminder emails (#389) stay off until 1 January.
