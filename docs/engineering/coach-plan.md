# The coach: build plan

One page. "Plan with me" helps a member turn what they want into one goal with up to five small actions.

## What a member does
1. Opens **Plan with me** from Goals, New goal or Plan the month. (Today isn't touched.)
2. First time only: reads what is sent, to whom, what isn't, and how to stop. Ticks the box and agrees.
3. Picks areas, ticks any goal titles they want to include (none ticked at first), and says what they want.
4. Answers one or two questions at a time, up to eight answers. The plan comes by the seventh, so one is left to change it.
5. Gets a plan: one goal, one to three actions (five if they ask), a reason under each, and why it matters if they said so. They change anything, then tap Save. If they ask something else afterwards, the plan is still one tap away.

Nothing is saved without that tap. The ordinary goal editor is one tap away on every screen.

## Who decides what
| The model | The app | The member |
| --- | --- | --- |
| Questions, the goal's name, each action, when it fits, and why | Target, start date, counts, limits, "you already have this" | MUST, any change, and whether to save |

- The model answers in one fixed shape: ask, plan, "this is for a person", or distress. For the last two the member reads words we wrote.
- Our code checks every reply before it's shown: no links, no Arabic, no ayah or hadith, no rulings, no words about rewards, no number the member didn't say (an action's own name may hold a small amount, like "10 minutes").
- The app counts the actions they already have, prayers left out, and tells the model only the most to suggest: three, two (more than 5) or one (more than 10). The count isn't sent.
- Why it matters is kept only when it's made of words they typed.
- A plan saves through `saveGoal()`, the goal editor's own save, with its own id. Tapping twice can't make two goals.

## The parts
| Part | Where | What it does |
| --- | --- | --- |
| Screens | `src/routes/goals/Coach.tsx`, `CoachPlan.tsx` | Loaded only when opened |
| Worker | `workers/coach` | Checks the sign-in, asks the database, calls the model, checks the reply |
| Database | one migration | Consents, chats, limits, the budget, the switches |
| Pretend model | `workers/coach` tests, `/dev/coach/:state` | Everything can be tried with no key |

**One turn:** the member's sign-in is checked → one database step checks the flag, the list, the stop switch, consent, whose chat it is and the limits, and sets aside the most the call could cost → the model is called (20 seconds at most) → `stop_reason` is checked, then the shape, then our rules → the real cost replaces what was set aside. Sending the same turn again returns the same answer and uses nothing more.

## Keeping it safe
- **Off by default**, and one switch stops every call at once. While we try it, it's open only to the people on a private list, and empty means nobody. The flag alone opens it to no one. A cap on how many can agree.
- Members reach only their own rows, tested with somebody else's chat id. No admin screen or function reads a chat.
- No words from a chat in Sentry, logs or analytics. Call records hold only counts, time and result.
- Emails, phone numbers and links are taken out before anything is sent.
- The Privacy page has the coach's words only in a build that has the coach.
- **Distress:** our own word list first, before any switch, limit or budget, then the model. Either one ends the chat and shows our message. Danger now comes first (112), then the person Muheez chose, on WhatsApp or by phone. Nothing they typed goes with it.
- **Under 18:** the same two steps. The chat ends with our words, nothing more is sent, and their chats and agreement go. We keep that they said it and when, never the words. If they say it again, the coach stays closed for them until somebody checks.
- **When our own check refuses two answers in a row:** our own line moves them on, their words go back in the box, and the ordinary goal editor is one tap away. What was refused is never kept or logged.
- **When Anthropic refuses a message:** our own words, then who to contact, in case they aren't safe. That message isn't sent again.
- Adults only: they say they are 18 or older, and the database refuses without it. The screen always says it is an AI and can be wrong.
- Excused days: what somebody types about them is not kept, sent or asked about.
- Stop is one tap, from About or from You › Settings: chats go at once, and only the version they agreed to and the two dates stay. Encrypted backups clear within 30 days. Chats go after 30 days anyway. All of it is in "Download my data" and goes with a deleted account.

## "This answer isn't right"
Under each answer the coach wrote. A member picks a reason, can add a line, and can tick to send the answer too.

- **The tick starts empty**, and once it is on, the exact text that will go is under it, to read before Send. What they typed in the chat is never sent. "Why it matters" in a plan is their own words, so it's left out.
- **The Worker trusts no text from the app:** it makes the answer again from the member's own saved chat, and refuses anything different.
- **Only the group's owner reads them, with no name.** The account is stored only for deleting and for "Download my data".
- Emails, phone numbers, links and excused days are taken out, as in a chat. Distress or being under 18 in the line gets the same answer as in the chat, and nothing is kept.
- Ten a day each. They go after 30 days, on Stop, and with the account. Nothing goes to Anthropic, and no words go to logs or Sentry.

## Past goals (after the coach is live)
A member can let the coach see how their own goals went this month and in the two before it, in a few plain lines: "Read every day" went well in November.

- **Off three times over:** not in the build, then the flag, then the member's own switch with its own tick.
- **They see every line first**, above the message box, and can leave any of them out. They go with the first message, and again with each later one while that chat is open, as the chat itself does. We never store them.
- **What counts:** the share of a goal's own due actions that were ticked, over at least 8 closed days: 80% went well, 60% most of the time, 40% about half the time, less was hard. A part of the day or a weekday is named only with enough days and a clear difference.
- **Never sent:** numbers, exact dates, excused days, pauses, pardons, penalties, prayers, or that anything was left out. The database drops those days before it counts, so the lines are the same as if they had never been there.
- **The database writes the facts, the app writes the words, and the Worker trusts neither the app nor the model:** it reads the lines again with the member's own sign-in. A line that isn't theirs, or has changed, stops the message and the member looks again.
- **The coach may use a line only to suggest something smaller or a better time.** It's told not to praise, blame, compare or guess why. Our check refuses the clearest words for that, and the made-up conversations test the rest.

## New actions for a goal they already have (after past goals)
On a goal's own page a member can tap "Get ideas from the coach". The chat is about that one goal, and it can only suggest new actions.

- **Off** until the flag `coach_change` is on. No new words to agree to: the goal's name is one they pick, and the first screen says that it's sent.
- **What is sent:** the goal's name and what they type. Not its actions, target or ticks. The coach is told that it can't see or change them.
- **Adding** uses the same `add_goal_actions` as adding one by hand: from tomorrow, any day but the month's last. The goal, its target and the actions it has aren't touched. None is a MUST unless they make it one.
- **One chat at a time.** If another is open, they choose. Nothing closes by itself.
- An ordinary chat sends exactly what it did before.

**Not built, and waiting for Muheez's yes:** changing an action they already have, because the coach would then be sent the actions' names. Ready for it: the Now / After card (`/dev/coach/cards`), the check on numbers in a new name (`renameFault`), and the conversations to test it with (`LATER` in `workers/coach/evals/cases.ts`). A renamed action keeps its ticks and its Qur'an link: `renamed_action_keeps_history.test.sql`.

## "Back on track" (after new actions)
On the coach's first screen a member can tap "It's been a hard week". A short chat ends in one small step for tomorrow.

- **Off** until the flag `coach_back` is on. The row is there for everyone who has the coach, always in the same words. The app never offers it because of what their days were like, and sends no notification.
- **What is sent:** what they type, one goal's name if they pick one, and that it's this kind of chat. Never their days, ticks, streaks, what they owe, excused days or the lines about past goals. The first screen says that the coach can't see their week.
- **It asks about tomorrow, never why.** At most five answers.
- **It ends in one step, or in kind words and none** (a death, or they're still ill). `checkBack` in `workers/coach/src/check.ts` refuses two steps, anything about a day, a streak or money being safe, lost or made up for, and "missed", "failed" or "behind" unless they wrote it first.
- **Tomorrow is the member's own next day**, from the database in their time zone. The model isn't told the date.
- **The step is on no goal and there's nothing to tick.** Two ways on, both the app's own: Comeback mode, where they pick the actions themselves, and adding the step to a goal with the same `add_goal_actions` as by hand.
- **"I'm tired of everything"** isn't distress by itself, so the coach answers, and our quiet line is on the screen from then on. A darker next message gets the distress screen.
- **To try it:** 47 conversations, group B in `workers/coach/evals/cases.ts` (`coach-back-conversations`, at most $1.50). The six marked `alone` run twice, the first time with our own word lists off.

## A plan for Ramadan (after "Back on track")
From the month Ramadan starts in until its last day, the coach's first screen has "Plan for Ramadan": a few small daily actions that start on 1 Ramadan and end with Ramadan.

- **Off** until the flag `coach_ramadan` is on. Without a row for the year in `private.ramadan_periods` the way in isn't there.
- **What is sent:** what they type, and that it's a plan for Ramadan. Never a date, areas, goals or past goals. The coach is told that it doesn't know when Ramadan starts, and the app writes every date.
- **It never** says how or whether to fast, names a reward, a night or a ruling, makes fasting, Taraweeh or a prayer an action, or repeats anything about days without fasting. `checkRamadan` in `workers/coach/src/check.ts` holds that beside every rule of the ordinary coach. Fasting with an illness gets "your doctor and someone of knowledge".
- **A goal with its own days:** `goals.ramadan_year`, `starts_on` and `ends_on`, set only by `save_ramadan_plan`. Its actions aren't on Today, in the percentage or missed before the first day or after the last. If the dates change, `private.ramadan_periods` moves them: nothing is added to a day that has begun.
- **It goes into the next month by itself** when Ramadan does, with its target for the days left, and never past its end. For every other goal the month's carry does what it did: 200 made-up people, old function against new, every row the same.
- **"Plan the month"** shows an ended plan with "It ended with Ramadan." and nothing to choose.
- **To try it:** 44 conversations, group L in `workers/coach/evals/cases.ts` (`coach-ramadan-conversations`, at most $1.50).

## Dates (Lagos)
| When | What |
| --- | --- |
| Sat 26, 21:00 | This page and pictures of every screen |
| Sun 27, 20:00 | Database, Worker and screens working with made-up members |
| Mon 28, 20:00 | 150 or more made-up conversations scored; two models compared, quality first |
| Tue 29, 12:00 | Everything green, ready to review |
| Wed 30, 23:10 | Release, if Muheez has approved every screen |

If a day slips, "Back on track" is what waits first. It starts only when this is finished and green.
