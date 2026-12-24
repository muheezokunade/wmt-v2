# Missed days: what to tell a member

Short answers for admins when a member asks why a day counts as missed. The rules themselves are in
[`docs/engineering/rules.md`](../engineering/rules.md); this page only says how they play out.

## D-05c: a note sent on WhatsApp

A member can mark a missed-day voice note as "Sent on WhatsApp". An admin finds it in the group, then confirms it or asks
for it again on Admin → Missed days.

- **It counts from the moment they tap it** (Muheez, 23 Dec; update `600000`). Ticking goes on while it waits, and no day is
  lost because nobody has checked yet. Until that update, the day stayed missed if no admin confirmed it before the day locked.
  Days that closed under the old rule stay as they were.
- If an admin asks for it again after its deadline, ticking pauses from that moment, never for the days before. Asked late at
  night, the member has until 9am in their own time zone.
- Notes that wait are easy to forget, because nothing stops for the member. Each evening the admins are told how many
  WhatsApp notes are waiting.
- A confirmed WhatsApp note hands in the note the same way a recording does. The Voice notes page lists only
  notes recorded in the app.
- AUD-02 (17 Dec): a recording only counts once the files Worker has stored it. A file record with no upload
  behind it can't be handed in.

## UNDO-MISS: a day that wrongly counted as missed

Admin → Missed days → **Undo a missed day**. For a mistake, such as ticks that didn't save. For a day that was really
missed, the buddy asks for a pardon instead.

- The streak is kept, the voice notes and donation it asked for are cancelled (the buddy's too), and bail-out coins
  spent on them come back. The day earns no coins or XP.
- The member is told. So is a buddy who still owed a voice note for it: "Voice note cleared for
  Tue 22 Dec". At night that one waits for the morning.
- Later days missed **only** because that one blocked ticking are undone with it, the buddy's as well. A day with
  another reason, such as an unpaid fee, stays missed.
- It covers the last 31 days, needs a reason and can't be put back. Only admins can read the reason: neither the member
  nor the buddy sees it, in the app or in a data download.
- An admin can't undo their own missed day; another admin does it. That holds for one that follows from a buddy's, too:
  it stays missed, and the screen says so. While the pardon panel is voting, wait for it.
