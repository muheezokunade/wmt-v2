# 29 to 30 December: the order

> **Replaced (Reviewer, 24 Dec).** The last families moved on the 24th or soon after, so nobody moves on the night of the 29th. Sign-ups now open on Saturday 26 December at about 07:30, and the address changes on Saturday 26 December, later that day (moved from Sunday 27th; Muheez, 26 Dec), with one last run after it for late payments (Muheez, 24 Dec): [main-address.md](main-address.md). The old app has no payment provider, so nothing new can arrive there once its address has changed. **The run on 1 January below isn't needed.** The rest of this page stays as a record.

Everyone still on the old app with a running membership moves to v2 on the night of the 29th. On the 30th Muheez tells them, sign-ups open at 20:00, and Goal-Setting Night is at 20:30. Times are Lagos.

**The Reviewer presses every button, with Muheez's yes on the board that day.** GitHub doesn't stop to ask him. The reasons behind each value are in [migration-switch.md](migration-switch.md), and helping members is in [launch-night.md](launch-night.md).

This order was tried on 24 December on a throwaway database with 72 made-up members, the clock set to that night. It has not been tried on production's data. The rehearsal on the 29th does that.

## Before the night

| When | What | Who |
| --- | --- | --- |
| By 27 Dec | On `main`: the compare fix and the family check (`c9-move-compare`). **Without it, the move ends red even when nothing is wrong** | Reviewer |
| By 28 Dec | On `main`: the two scripts that close old accounts (`c9-old-accounts`) | Reviewer |
| By 28 Dec | On `main`: a newcomer keeps their own January when their old account is moved on 1 January (`c9-second-move`) | Reviewer |
| Before 28 Dec, midday | Brevo live on production, or the decision to stay on 100 sign-in emails a day ([brevo-steps.md](brevo-steps.md)) | Muheez, Claude 5 |
| 28 Dec | Muheez agrees the message below, word for word | Muheez |
| Before midday on the 30th | The "Your membership is due tomorrow" notice names the right day (`720000`). It goes to everyone due on 1 January, from about 12:45 on the 30th | Claude 1, Reviewer |
| 29 Dec, all day | Nothing new is merged to `main`. `main` and production are the same version, with 0 updates to apply | Everyone |
| 29 Dec, afternoon | **The rehearsal.** Actions → **Migration dry run**, families `Falah, Himmah, Sabr, Azm, Barakah, Ihsan` (the last two only once they've moved, planned for the night of the 24th), **then_rest** and **running_only** ticked, running_date `2026-12-29`. Green, and the last table, "MG-02 checks", says ok on every row. **Write down the number after "then everyone else (29 Dec)":** that's how many move tonight | Reviewer |
| The same | If `payment_not_confirmed` isn't 0, an admin confirms those payments in the old app before 22:30, then the rehearsal is run again. Muheez looks at who is left out but ticked in the last 14 days | Muheez, an admin |
| By 21:30 | **Muheez's yes on the board:** the move, the buddies, and closing the old accounts | Muheez |

## The night

### 1. Backup, 22:40
**Backups** → `backup`, `production`. Then **Go live → `check`**: 0 updates to apply.

**Check:** the backup is green and shows tonight's time.

### 2. The move, just after 23:00
The old app's day locks at 23:00. First look in Actions: nothing is running or waiting for **Backups**, **Deploy** or **Update rehearsal** on production. Don't wait for the 23:10 release: it really runs in the early hours, and has nothing to release.

**Go live → `move`:**

| Box | Value |
| --- | --- |
| families | **empty** |
| again | not ticked |
| cutover | `2026-12-30` |
| moved_before | `2026-12-29` |
| running_on | `2026-12-29` |

No email goes to anyone. Azm's ten took just over a minute, so expect two to five minutes.

**Check, in the run's log:**
- `members_moved` is the rehearsal's number, plus anyone whose payment was confirmed since.
- **Leave day given** is the same number. Someone who had already booked the 30th themselves isn't counted.
- The last table, **"MG-02 checks"**, says ok on every row, and the run is green. **Only this table decides.** The tables above it include the families who moved earlier, so some of their totals differ.
- `not_an_email` and `failed` are 0.

### 3. Buddies, about 23:20
1. **Go live → `buddies`**, `apply` not ticked. **It always ends red: that's how the dry run works.** The Reviewer reads the pairs in the encrypted part.
2. If they're right: the same with `apply` ticked. This one MUST be green.
3. **Admin → Members → No buddy:** an admin pairs whoever is left by hand, Brother with Brother and Sister with Sister. Members who had no family in the old app have neither a family nor a buddy, so give them a family first. This can wait until the morning.

### 4. Say so on the board
"Moved: N. Checks ok. Buddies: N pairs, N left by hand." Numbers only.

**The old accounts stay open tonight.** Closed now, anyone opening the old app for Fajr would see "Cohort Access Paused" before they've heard why. The 30th is a day off for them, so nothing they tick there overnight matters.

**No move starts between 04:15 and 04:45,** when the account deletions run. The move works the same after midnight, with the same dates.

**Photos and voice notes from old posts don't move.** The runbook describes the step, but nobody has written the script. The posts' words are there. It can follow later, and it isn't a reason to hold the message.

## 30 December

| When | What | Who |
| --- | --- | --- |
| 07:30 | Someone who moved signs in with their old email, with Muheez's say, and sees their goals, streak and coins. **Go or no go for the message** | Reviewer, Muheez |
| 07:45 | **Close their old accounts,** so nobody ticks in two places. Only after the go. One query on v2, one on the old app: the steps, and how to undo one member, are in [migration-switch.md](migration-switch.md#closing-their-old-accounts-muheez-said-yes-on-22-dec). **Check:** `closed` equals `members` | Reviewer |
| By 08:00, straight after | **The message goes out.** Early matters: sign-in codes share one daily allowance with the evening's newcomers | Muheez |
| Through the day | **Admin → Needs you** and the sign-in code count. An email warns Muheez at 70 codes (210 with Brevo) | Admins |
| 19:30 | Muheez signs in and passes the second sign-in step. The Reviewer opens the Join page in a private window: it says sign-ups open on 30 December | Muheez, Reviewer |
| **20:00** | **Admin → Open or close sign-ups → Open sign-ups**, and confirm. A Join page someone is waiting on opens by itself within 20 seconds | Muheez |
| 20:02 | In a private window, the Join page shows its form. The first names appear in **Admin → Who signed up** | Reviewer |
| 20:30 | Goal-Setting Night | Muheez |

### The message (draft: Muheez decides the words)

> Assalamu alaikum. The new WMT app is ready for you: [link]
>
> Sign in with **the same email you used in the old app**. If it's a Google email, tap Continue with Google.
>
> Your goals, streak, coins and belt have moved with you. XP starts from zero for everyone.
>
> Today is a day off: nothing you miss counts. The old app is now closed for you.
>
> Tonight at 8:30pm is Goal-Setting Night, where we plan January together.
>
> Your next ₦5,000 is due on 1 January, in the new app. If you've already paid for January, there's nothing to pay.
>
> Can't get in? Reply here.

### "I already have an account in the old app" (the 30th or 31st)

**Don't use "Move me". It stays off until 1 January has passed.** Tried on made-up members that evening: it gives them their old goals back the same night, so the 30th closes as missed unless they do all of them by 23:00, and a missed 30th stops them ticking on the 31st. The button would also show to every newcomer.

**Any admin:** open **Admin → Members** and search their name, then their old email.

| What you find | What it means | What to do |
| --- | --- | --- |
| **Two accounts** | They moved last night, and joined again tonight with another email | They sign out, then sign in with **the old app's email**. Everything of theirs is there. Then deactivate the new account ([launch-night.md, case 4](launch-night.md)). Goals they set in it don't come across, so they set those again |
| **One account, under the old app's email, with their old streak and coins** | They moved last night, and are already in the right place | Nothing |
| **One account, under the old app's email, brand new** | Their membership wasn't running on the 29th, so they weren't moved | **They carry on in v2 and plan January there.** An admin looks in the old app for a December or January payment waiting to be confirmed, as below |
| **One account, under another email** | They weren't moved, and 1 January's move goes by email: it would make them a second account | They join again tonight with **the old app's email**, and set their goals there. The same WhatsApp number is fine, but the name is taken by their first account, so they add a surname. Then deactivate the first one, and look for a payment as below |

**The payment in the old app:**
- **There is one, and the money came in:** an admin confirms it there **before midnight on the 31st**. The 1 January move then brings their ticks, coins, belt and streak by itself. Their January stays exactly as they set it in v2.
- **There isn't one:** 1 January brings nothing, and that's fine. Give the Reviewer their name privately, never on the board. Their history can come later in January. They don't pay in the old app: they pay in v2, after their free days.

**If they care about their old streak,** they also tick in the old app on the 30th and 31st. Their old account is still open, because only moved members' accounts were closed. The streak that comes over is the old app's, so without those two days it starts again. The 30th then shows as missed in their history, but they owe nothing for it.

**To say to them (draft: Muheez decides the words):**

> You're in the right place. Carry on here and plan January tonight. Your history from before isn't lost: we're looking at it, and we'll tell you when it's here.

## If something fails

| Step | What members see | What to do | Who |
| --- | --- | --- | --- |
| The backup, or `check` | Nothing | Run it again once. **No green backup, no move** | Reviewer |
| The move refuses to start | Nothing | It names the box that's wrong. "Have moved already" means a family is in the box: empty it | Reviewer |
| The move stops halfway | Nothing. Members don't know yet, and the old app still works | Run it again with the same values. It carries on from where it stopped, and nothing is doubled | Reviewer |
| It stops twice at the same place | Nothing | Stop. The full error is encrypted for the Reviewer. **Don't send the message or close any old account** | Reviewer, with Claude 9 |
| A row in "MG-02 checks" says NOT OK | Nothing | The same: no closing, no message. Fix forward and run the move again. There's no restore: it would lose what everyone in v2 has done since 22:40 | Reviewer, with Claude 9 |
| Buddies | Nothing | Leave it. An admin pairs by hand in the morning. It doesn't hold the message | Admins |
| `closed` isn't `members` | Someone may still be able to tick in the old app | Send the message anyway. Run both parts again: the list shows only accounts still open in the last export, and closing twice does no harm | Reviewer |
| **Not right by 08:00 on the 30th** | Nothing. The old app still works for them | **The message waits, and so does closing the old accounts.** Muheez says whether it goes in the evening or the next day. The 30th is already a day off, but **the 31st counts**, so if the message slips past the 30th, the Reviewer decides about that day before anyone signs in | Muheez, Reviewer |
| Sign-in codes run out | "Use Google" on the sign-in page. With Brevo, codes come late instead | Tell people to use Continue with Google. The allowance starts again at 01:00 | Admins |
| Opening sign-ups: the page won't work for Muheez | "Sign-ups open on 30 December" | **Go live → `oneoff`**, script `sign-ups-open.sql`. About 2 minutes | Reviewer, on Muheez's word |
| The Join page is open but sign-ups fail | An error on the form | Close sign-ups the same way, say at the event that they open later tonight, and post the message's words on #830. Places already saved are kept | Muheez closes; Claude 5 looks |
| A flood of false sign-ups | Names nobody knows in **Who signed up** | [launch-night.md, case 8](launch-night.md) | Muheez |

## 1 January, between 00:05 and 01:00

**Not before midnight:** with these dates, a run cut off on the 31st couldn't be finished by running it again. Before 01:00 is best, because that's when January's fees fall due.

The same `move` once more, with Muheez's yes: families **empty**, cutover `2027-01-01`, moved_before `2027-01-01`, running_on `2026-12-31`. It moves anyone who paid in the old app after the 29th, and brings over old-app payments confirmed late. **It may move nobody, and that's fine.**

Payments have been live in v2 since 19 December, so people can pay there from the 30th. If someone paid January in both apps, they get one month, not two: check for that in **Admin → Payments** and refund one.

**Newcomers who had an old account:** the log says how many already used v2 before this move, and how many of those have goals of their own, which are kept. Tell each of them their history is here.

Then close the old accounts of anyone it moved, with the dates in `close-old-list.sql` changed to that night.

### Tell whoever it moved, by 08:00 on 1 January

**Nothing tells them by itself.** They've never signed in, so their phones can't get notices. The 1st can be a day off, but **the 2nd counts**: someone nobody told would miss it, and owe a voice note and a donation.

1. **How many:** `members_moved` in the run's log. If it's 0, stop here.
2. **Who:** in v2 production's SQL editor. It only reads. It shows names and emails, so it stays on that screen: never on #830, in a file or in a screenshot.

```sql
-- moved-on-1-january
select p.first_name, u.email, u.created_at < timestamptz '2026-12-31 23:00+00' as already_in_v2,
       coalesce(u.last_sign_in_at > m.moved_at, false) as signed_in_since
  from migration.id_map m join auth.users u on u.id = m.new_id left join public.profiles p on p.id = u.id
 where m.old_table = 'users' and m.moved_at >= timestamptz '2026-12-31 23:00+00' and m.moved_at < timestamptz '2027-01-01 07:00+00'
 order by already_in_v2, first_name;
```

3. **Muheez or an admin messages each one** where `already_in_v2` is false. Where it's true, they use v2 already: tell them only that their history is here.
4. **That evening,** run it again. Anyone new whose `signed_in_since` is still false gets a second message.

**The message (draft: Muheez decides the words)**

> Assalamu alaikum. The new WMT app is ready for you: [link]
>
> Sign in with **the same email you used in the old app**. If it's a Google email, tap Continue with Google.
>
> Your goals, streak, coins and belt have moved with you. XP starts from zero for everyone.
>
> Today is a day off. Your days count from tomorrow, 2 January, so please sign in today and look at your goals.
>
> If you've already paid for January, there's nothing to pay. If not, your ₦5,000 is due now, in the new app.
>
> Can't get in? Reply here.

**If someone can't be reached by 23:00 on the 2nd,** the Reviewer asks Muheez about that day before it closes. **If Muheez says no to 1 January off,** take the "Today is a day off" line out and send it as early as possible: the 1st counts too.
