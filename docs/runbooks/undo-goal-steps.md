# Undo: goal steps and the owner's goal opening

For `20270222997710` (goal opening) and `20270222997700` (goal steps). Production only with Muheez. Each undo is one transaction: if it stops, nothing of it has changed.

## Order

1. **The app first.** Release the app without the new goal screens and the opening. The screens read the new columns, so once these are gone the Goals page fails in any app that still asks for them. A phone that still has the old page open needs a reload. An app that still sends the new fields would save "for 3 days" as all month.
2. `scripts/oneoff/2027-01-goal-opening-undo.sql` (997710).
3. `scripts/oneoff/2027-01-goal-steps-undo.sql` (997700). It stops, with nothing changed, if 997710 is still in.

997710 can be undone alone: do step 2 only, once the app no longer has the opening.

## What stays

Every goal, action, tick, closed day, streak, XP and coin. Actions keep the dates they have, so a plan goes on by itself until the month ends. What members changed while goal setting was open stays too.

## What's lost

- How many days an action was for, which one it follows, its place in the list, and that a target is worked out. The target's number stays, and no longer follows the actions.
- The list of openings. An opening that's still running ends at once. The audit log keeps who opened it and until when.

## The month's last day

Without the day count, the carry can't tell an action that has done its days from one that runs all month, if its last day is the month's last day:

- **It would be carried into the next month as an all-month action.** The undo prints how many there are as `would_be_carried`. That includes an action that had no day left, which is dated the 1st. Members can change or drop them while they plan the month.
- **A goal whose actions all ended earlier** would be carried with no actions.
- **On the Goals page**, an action that ends before the month does no longer shows. Today still shows it on its days.

So if `would_be_carried` isn't 0, agree with Muheez what to do before noon on the month's last day.
