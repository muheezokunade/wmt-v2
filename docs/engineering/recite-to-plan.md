# Recite to someone (`c5-recite-to`): the plan

One page, no code yet (Reviewer, #830, 25 Dec). A member records herself reciting a portion. Her buddy, or a checker in
her Qur'an circle, listens and answers. It's built after Monday's join, on its own branch behind a switch, and Muheez sees
it in pictures first. **The rule throughout:** nothing listens, transcribes or judges the recitation. Only a person does.
The app shows no ayah text of its own beside it, only the source's text, as the reader does.

## What exists, and what's reused

- **Circles** (`20270101090000_quran_circle.sql`):
  - `quran_circle_members.role` already has `checker`.
  - `quran_recitations` already holds a check: member, checker, portion, rating 1 to 3, feedback up to 500 characters, `checked_at`, `revision_due_on`.
  - Today it's a check without a recording.
- **Voice notes:** the `files` table, its private storage, the recorder (`VoiceRecorder`, Opus, 10 minutes, kept on the phone until sent), the player, and the file cleaner that deletes a file once `retention_until` passes.
- **Buddies:** each family's buddy pairs (`buddyOf`).

## How it works for a member

1. **Ask:** Qur'an › Circle or Memorise › **"Recite to someone"**.
   - She chooses who listens: **her buddy**, or **a checker in her circle**. Only people she already shares a family or circle with are offered.
   - **Brothers recite to brothers, and sisters to sisters.** The database refuses any other pair, not only the list of choices (Reviewer, 25 Dec). Buddies already match; a circle's checker may not, so the send function compares the two members' recorded gender and refuses with `not_allowed` if they differ or either is missing. The proof checks a brother sending to a sister checker, and the reverse.
   - She chooses the portion from the source's surah and ayah list, never typed by hand (for example "Al-Mulk 1 to 10").
   - Then she records, up to 10 minutes. Before sending, she can listen back and record again.
2. **The listener** gets one notice, worded for a locked screen: **"Aisha sent you a recitation"**. The surah and ayaat show only inside the app, never in the notice's title or body or in a push or email.
   - It opens a page with the player and the portion's text from the source, to follow along.
   - She answers in one or both ways:
     - a short voice note back, up to 2 minutes;
     - for a circle checker, the circle's existing rating and feedback.
   - Nothing about it is shown to anyone else, or in the circle's totals.
3. **The member** gets "Yusuf listened to your recitation", and the answer.
   - A rating may set a revision day, as `revision_due_on` does now, which feeds the revision days already in Memorise.

## Who can hear it

| | The recitation | The answer |
|---|---|---|
| The member | Yes | Yes |
| The person she chose | Yes | Yes (their own) |
| The rest of her family or circle, facilitators, group admins | **No** | **No** |
| Moderators | Only if one of the two reports it, as with a reported family message today | Same |

- **Kept private by the database, not the screen:**
  - New file kinds `recitation` and `recitation_answer`, always `visibility = 'private'`.
  - A `recitation_listeners` row naming exactly one listener.
  - The signed address is given only to those two, through a security-definer function on the F-19 list.
  - Proof in the style of `excused_private`: another member, an admin and the facilitator get nothing, not even a count.
- **If either leaves the circle or family before it's heard,** it's withdrawn: the listener loses access, and the member is told "Not heard. You can send it to someone else".

## How long, and how it's deleted

- **30 days after it's sent, heard or not:** the recording and the voice answer are deleted, through `retention_until` and the file cleaner. The circle's rating and written feedback stay, as now: they're text, and her own record.
  - The line that stays says so, for both of them: **"Recording removed after 30 days"**, so nobody thinks it was lost. A recording she deleted herself says "Recording deleted".
- **The member** can delete her recitation at any time ("Delete my recitation"), even after it's been heard. The listener's access ends at once.
- **The listener** can delete their own answer.
- **Starring is off for these.** A recitation is for listening and answering, not a library.
- **If she leaves the group or deletes her account,** both go with her other files, as `deactivate` does now.
- **Signing out** removes any unsent recording kept on the phone (`offline-open`'s member lists, `wmt.recitation-draft.<member>`).

## Not part of this

There's no score from a machine, no ranking, no streaks, and nothing public. It never ticks an action, earns a reward or counts against a day (the circle tables' own rule).

## To agree before code

1. **Muheez (the Reviewer is asking):** 30 days, or shorter (14)? And a buddy as well as circle checkers? Both are built as written here unless he says otherwise.
2. **The voice answer's length:** 2 minutes (agreed).
3. **Pictures** at 360, 390 and 1440, Dawn and Dusk: asking, recording, the listener's page, the answer, and "Not heard".
