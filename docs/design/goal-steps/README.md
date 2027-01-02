# GOAL-STEPS: setting a goal in three steps

Approved by Muheez on Saturday 2 January 2027 (pictures and a tappable sample). Build it switched off; he sees the finished screens before any member does.

`sample.html` is the sample he approved: open it in a browser. The words, the order and the look are approved. Where the app already has a component (buttons, sheets, chips, fields), use it, rounded like the cards and with no dividing lines.

## What it replaces
"New goal" (`/goals/new`) becomes three steps. Everything the page asks today can still be set. Editing a saved goal opens step 2, with the goal at the top to change step 1. Today's page stays while the switch is off.

1. **Goal**: the goal; the part of life (pillar); "How will you know you've reached it?": *I've done all my actions* (the target is worked out) or *I've reached a number* (today's target and unit); why, behind a link.
2. **Actions**: a numbered list. Each action is its own page: what, how much each time, how often, for how long (*A few days* with a number, or *All month*), when it starts (*Tomorrow*, or *After "X"*), then time of day, MUST, what one tick counts as, and "Skip on excused days" (sisters only), behind one link. A sentence at the bottom gives the days and dates.
3. **Plan**: each action on the month with its dates, then Save. The saved screen shows what Today will show on the first day, and what's up next.

## Rules
- "For N days" means N days the action falls on (5 weekdays from Monday end on Friday).
- "After X" starts on the action's first day after X's last one. The dates are fixed: a missed, paused, free or excused day doesn't move them.
- X must end, and can't come after itself. Changing X's days moves what follows it, but never a day that has passed or an action already started. Removing X: what followed it follows what X followed.
- An action counts only between its first and last day. Before and after, it isn't on Today, in the 80%, in the day's close, in reminders or on the family's page. A day with no action due is what it is today.
- A plan ends with the month. An action that has done its days isn't carried into the next month, and never comes back as an endless one (today's carry clears `effective_to`).
- The goal window, change requests and "starts tomorrow" stay as they are.
- "I've done all my actions": the target is the number of planned ticks, kept right when actions are added, changed or removed.
- Today: after the actions, one quiet line, "Up next: <action>, Fri 8 Jan". Only for the member.
- Nothing is saved until Save, and a half-written goal is kept on the phone, as now.

## Parts
- **Database** (Claude 8): `20270223033000`, additive: how many days, which action it follows, whether the target is worked out. The server works out every date; `save_goal` and the other writers accept the new fields and behave the same without them. Undo script, pgTAP, export, old app versions still saving.
- **Screens** (Claude 9): `VITE_GOAL_STEPS`, off. `/dev/goals/steps` preview. The same date rules in `src/lib`, tested against the same table of cases as the database.
