# FEES-JANUARY: a pretend 1 to 20 January on #908's fee rules

Made-up members in a group of their own, in Lagos, run by `scripts/pretend-day/fees-january.sql` on `c5-monday-join-2` (#908) `61a7febf`. Times are Lagos. The clock moved 5 minutes at a time from 9am on 30 December to 11:55pm on 20 January and ran each job at its own minute: the close every minute, the notices at :05/:20/:35/:50, free days and fee blocks at :10, renewal reminders at :40, card renewals every minute. Everyone ticks all their actions at 8pm unless ticking is paused. "Queued" is when the notice was made; "Sent" is its `send_after`, the earliest moment it can be pushed ("same" when that is the moment it was made).

Each repeated notice is shown once, with how many times it came.

## What it found (for the Reviewer before any fix)

The checks, as the run printed them:

```
1..7
ok 1 - nobody who pays no fee, or is paid to 31 January, is told to pay (none)
ok 2 - nobody is blocked before their last moment, and each one from the next minute (due_never Wed 06 Jan 23:01, new_never Fri 15 Jan 23:01, paused Sat 16 Jan 23:01)
not ok 3 - no two notices say the same thing to the same person on one day (blocked: Ticking is still paused; new_never: Ticking is still paused; blocked: Ticking is still paused; paused: Ticking is still paused; buddy_fee: Member 9 need...
ok 4 - no two different fee notices reach one person within an hour (none)
ok 5 - nobody is blocked at midnight on 1 January (none)
ok 6 - nobody who paid is ever refused a tick (none)
ok 7 - the family and buddies never see a fee (none)
```

**What's right.** Nobody who pays no fee, or has paid to 31 January, is told to pay. Nobody is blocked at midnight on 1 January. Each one who doesn't pay can tick until 11pm on their last day and is refused from 23:01, exactly one minute after (due_never Wed 6, new_never Fri 15, paused Sat 16). The paused member's fee, reminders and deadline all move on by the pause's 10 days. Nobody who paid is ever refused a tick. The family and the buddy never see anything about a fee: a blocked member shows 0% and "quiet", like any missed day. A buddy whose partner is blocked by a fee is never asked for a voice note (a day blocked by the fee owes nothing).

**Findings.**
1. **~~Urgent notices at midnight~~: not a fault (withdrawn, Reviewer 01:33).** "Your membership is due today" and "This month's ₦5,000 didn't go through" are made at 00:00 but go through `queue_notification_by_day`, which moves `send_after` to 5:00am, the end of quiet hours; the Sent column shows it. Nothing is pushed between 23:30 and 05:00, except "Your 10 days have ended" at 11:10pm, before quiet hours.
2. **The same words twice a day while blocked.** "Ticking is still paused" comes at 5:35am and again at 8:05pm, with the same words, every day: 26 times in 13 days for due_never. (Not about fees: "Your reflection is due" and "Member 9 needs you" come at 7:05 and 8:05 with the same words, before the 9am deadline.)
3. **A late payment moves the month.** due_pays, due on 1 January, paid on the 3rd at 2pm and is now paid to 2pm on 3 February ("You're paid up to 2 February"); buddy_fee paid on the 4th at noon and is paid to noon on 4 February ("You’re paid up to 3 February"). The days between the due date and the payment are free, and the month ends mid-afternoon instead of at midnight. Is that what's meant?
4. **"Paid up to" one day short after free days.** new_pays paid on their last free day and is paid to 11pm on 10 February (the 10th's lock), but is told "You're paid up to 9 February", and the Membership page says the same (`paidUpTo` takes a day off the end, which is right for a month ending at midnight, not at 11pm).
5. **Not a fault, from the run itself:** "Your payment arrived" is sent at once here because the run's payment row is stamped with the real clock, not the pretend one. In production a payment applied within 30 minutes of starting sends nothing.


## due_pays: returning, due 1 January by card; the card is refused (and on the retry), and they pay from Membership on the 3rd at 2pm

**What happens:** Fri 01 Jan 00:00 card charged and refused; Sat 02 Jan 00:00 card charged and refused; Sun 03 Jan 14:00 pays from Membership: applied.

| Queued | Sent | Urgent | Title | Words |
|---|---|---|---|---|
| Wed 30 Dec 12:40 | same |  | Your membership renews on Friday 1 January | ₦5,000 from your card ending 4081. To use another card, change it in Membership. |
| Fri 01 Jan 00:00 | Fri 01 Jan 05:00 | yes | This month's ₦5,000 didn't go through | Renew from Membership by 11pm on Wednesday 6 January to keep ticking. |
| Sun 03 Jan 14:00 | same |  | Your payment arrived | You're paid up to 2 February. |
| each morning, 5:35 | | Your day is ready | 21 times ("3 actions today. First up: Action 1.") |

- **Ticking stops:** never.
- **Ticks refused:** none.
- **Each day closes as** (P perfect, M missed, none = nothing to tick yet): 30 P 31 P 01 P 02 P 03 P 04 P 05 P 06 P 07 P 08 P 09 P 10 P 11 P 12 P 13 P 14 P 15 P 16 P 17 P 18 P 19 P 20 P.
- **Membership on the 20th:** active, paid to Wed 03 Feb 14:00.
- **The family sees** (9pm): pct 100, paused false; quiet up to 0 days. Nothing about a fee.
- **The buddy sees** (9pm): their % (100). Nothing about a fee.

## due_never: returning, due 1 January, no card; never pays

| Queued | Sent | Urgent | Title | Words |
|---|---|---|---|---|
| Wed 30 Dec 12:40 | same |  | Your next month starts Friday 1 January | Pay ₦5,000 from Membership by 11pm on Wednesday 6 January to keep ticking. |
| Fri 01 Jan 00:00 | Fri 01 Jan 05:00 | yes | Your membership is due today | ₦5,000 keeps the platform and community running. Pay from Membership by 11pm on Wednesday 6 January to keep ticking. |
| Wed 06 Jan 09:10 | same | yes | Last day to pay | Pay ₦5,000 on your Membership page by 11pm today. If not, ticking pauses from tomorrow, and each day until you pay is missed. |
| Thu 07 Jan 05:35 | same |  | Ticking is paused | Pay ₦5,000 on your Membership page to tick again. |
| Fri 08 Jan 05:35 (and 25 more, to Wed 20 Jan 20:05) | same |  | Ticking is still paused | Pay ₦5,000 on your Membership page to tick again. |
| each morning, 5:35 | | Your day is ready | 7 times ("3 actions today. First up: Action 1.") |

- **Ticking stops:** Wed 06 Jan 23:01 (last moment to pay: Wed 06 Jan 23:00).
- **Ticks refused:** Thu 07 Jan to Wed 20 Jan, every day (ticking_blocked).
- **Each day closes as** (P perfect, M missed, none = nothing to tick yet): 30 P 31 P 01 P 02 P 03 P 04 P 05 P 06 P 07 M-blocked 08 M-blocked 09 M-blocked 10 M-blocked 11 M-blocked 12 M-blocked 13 M-blocked 14 M-blocked 15 M-blocked 16 M-blocked 17 M-blocked 18 M-blocked 19 M-blocked 20 M-blocked.
- **Membership on the 20th:** blocked, paid to Fri 01 Jan 00:00.
- **The family sees** (9pm): pct 0, paused false; pct 100, paused false; quiet up to 14 days. Nothing about a fee.
- **The buddy sees** (9pm): their % (0, 100). Nothing about a fee.

## new_pays: new: 10 free days from 1 January; pays on the last one at 3pm

**What happens:** Sun 10 Jan 15:00 pays from Membership: applied.

| Queued | Sent | Urgent | Title | Words |
|---|---|---|---|---|
| Thu 31 Dec 19:05 | same |  | Tomorrow counts | Your first day is tomorrow, Friday 1 January. It counts from Fajr. |
| Fri 08 Jan 09:10 | same |  | Your 10 days end Sunday 10 January | If WMT is working for you, stay with us: ₦5,000 a month keeps the platform and community running. Pay now, and your month starts when your 10 days end. |
| Sun 10 Jan 15:00 | same |  | Your payment arrived | You're paid up to 9 February. |
| each morning, 5:35 | | Your day is ready | 20 times ("3 actions today. First up: Action 1.") |

- **Ticking stops:** never.
- **Ticks refused:** none.
- **Each day closes as** (P perfect, M missed, none = nothing to tick yet): 31 none 01 P 02 P 03 P 04 P 05 P 06 P 07 P 08 P 09 P 10 P 11 P 12 P 13 P 14 P 15 P 16 P 17 P 18 P 19 P 20 P.
- **Membership on the 20th:** active, paid to Wed 10 Feb 23:00.
- **The family sees** (9pm): pct -, paused false; pct 100, paused false; quiet up to 0 days. Nothing about a fee.
- **The buddy sees** (9pm): their % (100, null). Nothing about a fee.

## new_never: new: 10 free days from 1 January; never pays

| Queued | Sent | Urgent | Title | Words |
|---|---|---|---|---|
| Thu 31 Dec 19:05 | same |  | Tomorrow counts | Your first day is tomorrow, Friday 1 January. It counts from Fajr. |
| Fri 08 Jan 09:10 | same |  | Your 10 days end Sunday 10 January | If WMT is working for you, stay with us: ₦5,000 a month keeps the platform and community running. Pay now, and your month starts when your 10 days end. |
| Sun 10 Jan 23:10 | same | yes | Your 10 days have ended | To stay with us, pay ₦5,000 from Membership by 11pm on Friday 15 January and keep ticking. |
| Fri 15 Jan 09:10 | same | yes | Last day to pay | Pay ₦5,000 on your Membership page by 11pm today. If not, ticking pauses from tomorrow, and each day until you pay is missed. |
| Sat 16 Jan 05:35 | same |  | Ticking is paused | Pay ₦5,000 on your Membership page to tick again. |
| Sun 17 Jan 05:35 (and 7 more, to Wed 20 Jan 20:05) | same |  | Ticking is still paused | Pay ₦5,000 on your Membership page to tick again. |
| each morning, 5:35 | | Your day is ready | 15 times ("3 actions today. First up: Action 1.") |

- **Ticking stops:** Fri 15 Jan 23:01 (last moment to pay: Fri 15 Jan 23:00).
- **Ticks refused:** Sat 16 Jan to Wed 20 Jan, every day (ticking_blocked).
- **Each day closes as** (P perfect, M missed, none = nothing to tick yet): 31 none 01 P 02 P 03 P 04 P 05 P 06 P 07 P 08 P 09 P 10 P 11 P 12 P 13 P 14 P 15 P 16 M-blocked 17 M-blocked 18 M-blocked 19 M-blocked 20 M-blocked.
- **Membership on the 20th:** blocked, paid to -.
- **The family sees** (9pm): pct -, paused false; pct 0, paused false; pct 100, paused false; quiet up to 5 days. Nothing about a fee.
- **The buddy sees** (9pm): their % (0, 100, null). Nothing about a fee.

## paid_jan: paid to 31 January

| Queued | Sent | Urgent | Title | Words |
|---|---|---|---|---|
| each morning, 5:35 | | Your day is ready | 21 times ("3 actions today. First up: Action 1.") |

- **Ticking stops:** never.
- **Ticks refused:** none.
- **Each day closes as** (P perfect, M missed, none = nothing to tick yet): 30 P 31 P 01 P 02 P 03 P 04 P 05 P 06 P 07 P 08 P 09 P 10 P 11 P 12 P 13 P 14 P 15 P 16 P 17 P 18 P 19 P 20 P.
- **Membership on the 20th:** active, paid to Mon 01 Feb 00:00.
- **The family sees** (9pm): pct 100, paused false; quiet up to 0 days. Nothing about a fee.

## no_fee: pays no fee

| Queued | Sent | Urgent | Title | Words |
|---|---|---|---|---|
| each morning, 5:35 | | Your day is ready | 21 times ("3 actions today. First up: Action 1.") |

- **Ticking stops:** never.
- **Ticks refused:** none.
- **Each day closes as** (P perfect, M missed, none = nothing to tick yet): 30 P 31 P 01 P 02 P 03 P 04 P 05 P 06 P 07 P 08 P 09 P 10 P 11 P 12 P 13 P 14 P 15 P 16 P 17 P 18 P 19 P 20 P.
- **Membership on the 20th:** none (pays no fee).

## paused: paused 22 to 31 December, which moves the fee from 1 to 11 January; never pays

**What happens:** Sun 20 Dec 10:00 fee date after the pause: Mon 11 Jan 00:00.

| Queued | Sent | Urgent | Title | Words |
|---|---|---|---|---|
| Sat 09 Jan 12:40 | same |  | Your next month starts Monday 11 January | Pay ₦5,000 from Membership by 11pm on Saturday 16 January to keep ticking. |
| Mon 11 Jan 00:00 | Mon 11 Jan 05:00 | yes | Your membership is due today | ₦5,000 keeps the platform and community running. Pay from Membership by 11pm on Saturday 16 January to keep ticking. |
| Sat 16 Jan 09:10 | same | yes | Last day to pay | Pay ₦5,000 on your Membership page by 11pm today. If not, ticking pauses from tomorrow, and each day until you pay is missed. |
| Sun 17 Jan 05:35 | same |  | Ticking is paused | Pay ₦5,000 on your Membership page to tick again. |
| Mon 18 Jan 05:35 (and 5 more, to Wed 20 Jan 20:05) | same |  | Ticking is still paused | Pay ₦5,000 on your Membership page to tick again. |
| each morning, 5:35 | | Your day is ready | 16 times ("3 actions today. First up: Action 1.") |

- **Ticking stops:** Sat 16 Jan 23:01 (last moment to pay: Sat 16 Jan 23:00).
- **Ticks refused:** Sun 17 Jan to Wed 20 Jan, every day (ticking_blocked).
- **Each day closes as** (P perfect, M missed, none = nothing to tick yet): 30 paused 31 paused 01 P 02 P 03 P 04 P 05 P 06 P 07 P 08 P 09 P 10 P 11 P 12 P 13 P 14 P 15 P 16 P 17 M-blocked 18 M-blocked 19 M-blocked 20 M-blocked.
- **Membership on the 20th:** blocked, paid to Mon 11 Jan 00:00.
- **The family sees** (9pm): pct 0, paused false; pct 100, paused false; pct 100, paused true; quiet up to 4 days. Nothing about a fee.
- **The buddy sees** (9pm): their % (0, 100). Nothing about a fee.

## buddy_fee: returning, due 1 January, no card, while their buddy is blocked; sends that buddy's note on the 1st; pays on the 4th at noon

**What happens:** Fri 01 Jan 08:00 sends their buddy's voice note (8am); Mon 04 Jan 12:00 pays from Membership: applied.

| Queued | Sent | Urgent | Title | Words |
|---|---|---|---|---|
| Wed 30 Dec 12:40 | same |  | Your next month starts Friday 1 January | Pay ₦5,000 from Membership by 11pm on Wednesday 6 January to keep ticking. |
| Fri 01 Jan 00:00 | Fri 01 Jan 05:00 | yes | Your membership is due today | ₦5,000 keeps the platform and community running. Pay from Membership by 11pm on Wednesday 6 January to keep ticking. |
| Fri 01 Jan 07:05 (and 1 more, to Fri 01 Jan 08:05) | same | yes | Member 9 needs you | Send them a 2-minute voice note by 9am. |
| Mon 04 Jan 12:00 | same |  | Your payment arrived | You're paid up to 3 February. |
| each morning, 5:35 | | Your day is ready | 21 times ("3 actions today. First up: Action 1.") |

- **Ticking stops:** never.
- **Ticks refused:** none.
- **Each day closes as** (P perfect, M missed, none = nothing to tick yet): 30 P 31 P 01 P 02 P 03 P 04 P 05 P 06 P 07 P 08 P 09 P 10 P 11 P 12 P 13 P 14 P 15 P 16 P 17 P 18 P 19 P 20 P.
- **Membership on the 20th:** active, paid to Thu 04 Feb 12:00.
- **The family sees** (9pm): pct 100, paused false; quiet up to 0 days. Nothing about a fee.
- **The buddy sees** (9pm): their % (100). Nothing about a fee.

## blocked: buddy_fee's buddy: missed the 31st and never sends its voice note; paid to 31 January

| Queued | Sent | Urgent | Title | Words |
|---|---|---|---|---|
| Thu 31 Dec 20:05 | same |  | Still time today | 3 actions left. You need 3 more for 80%. |
| Thu 31 Dec 22:05 | same | yes | One hour to the lock | 3 more and today counts. |
| Fri 01 Jan 05:35 | same |  | Yesterday was missed | You owe a 5-minute voice note by 9am, and the proof of a ₦5,000 donation by 11pm Sun. |
| Fri 01 Jan 07:05 (and 1 more, to Fri 01 Jan 08:05) | same | yes | Your reflection is due | 5 minutes on yesterday. Due 9am. |
| Fri 01 Jan 09:05 | same |  | Ticking is paused | Your voice note for Thu 31 Dec is overdue. Record it to tick again. |
| Sat 02 Jan 05:35 (and 3 more, to Sun 03 Jan 20:05) | same |  | Ticking is still paused | Your voice note for Thu 31 Dec is overdue. Record it to tick again. |
| Sun 03 Jan 17:05 | same | yes | Donation proof due soon | Upload the proof by 11pm Sun. |
| Mon 04 Jan 05:35 (and 33 more, to Wed 20 Jan 20:05) | same |  | Ticking is still paused | Your voice note for Thu 31 Dec is overdue. Record it to tick again. 1 more thing is overdue too. |
| each morning, 5:35 | | Your day is ready | 2 times ("3 actions today. First up: Action 1.") |

- **Ticking stops:** never.
- **Ticks refused:** Fri 01 Jan to Wed 20 Jan, every day (ticking_blocked).
- **Each day closes as** (P perfect, M missed, none = nothing to tick yet): 30 P 31 M 01 M-blocked 02 M-blocked 03 M-blocked 04 M-blocked 05 M-blocked 06 M-blocked 07 M-blocked 08 M-blocked 09 M-blocked 10 M-blocked 11 M-blocked 12 M-blocked 13 M-blocked 14 M-blocked 15 M-blocked 16 M-blocked 17 M-blocked 18 M-blocked 19 M-blocked 20 M-blocked.
- **Membership on the 20th:** active, paid to Mon 01 Feb 00:00.
- **The family sees** (9pm): pct 0, paused false; pct 100, paused false; quiet up to 21 days. Nothing about a fee.
- **The buddy sees** (9pm): their % (0, 100). Nothing about a fee.

