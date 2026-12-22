# WMT v2 redesign: pictures of the design boards

**UX Auditor.** These are pictures of the boards on the design canvas, which is private. They are here so builders who can't open the canvas can see them. This branch holds pictures and notes only: no app code, and nothing here runs.

- **Every board** is drawn for a 390-wide phone and shown in Dawn, Dusk and Plain. Pictures are 1 pixel to 1 CSS pixel, so sizes can be measured straight off them.
- **Tablet (820) and laptop (1440)** are drawn for Community, Today, You and the Qur'an home, in [the last section](#tablet-and-laptop-widths).
- **Outline** is the same board measured into text: each line is `top left  what`, in px. Text is `size/weight "words"`. `[button w×h radius r filled|outlined]` is the control the words sit in, `[tap]` a plain tappable row, `box` a card. Spacing is the difference between two tops.
- **Colours** for the three looks are in [tokens.css](tokens.css). Font: Manrope, with tabular figures for numbers.
- **Names, numbers, prices and dates are made up.**
- **Not drawn:** tablet and laptop widths for any other screen.

## What is approved

- **Approved as the new look** (Reviewer's note on #27, 22 Dec): Today, You, Community and the Qur'an home.
- **Four changes agreed as builds** (#27, comment 7949378953): the Must do pill, year goals always showing, the per-day money line, and the budget button that names its month.
- **Everything else here is a design, not yet a build.** Muheez decides which become builds, and the Reviewer assigns them. Each section's notes end with what still needs his yes.

## Today

![Today, Dawn](sheets/today.png)

| Board | Dawn | Dusk | Plain | Measured |
|---|---|---|---|---|
| Today · afternoon | [picture](pictures/TodayDay-dawn.png) | [picture](pictures/TodayDay-dusk.png) | [picture](pictures/TodayDay-plain.png) | [outline](outlines/TodayDay.txt) |
| Today · after 11:00pm | [picture](pictures/TodayClosed-dawn.png) | [picture](pictures/TodayClosed-dusk.png) | [picture](pictures/TodayClosed-plain.png) | [outline](outlines/TodayClosed.txt) |
| Today · first evening | [picture](pictures/TodayFirst-dawn.png) | [picture](pictures/TodayFirst-dusk.png) | [picture](pictures/TodayFirst-plain.png) | [outline](outlines/TodayFirst.txt) |
| Today · excused day | [picture](pictures/TodayExcused-dawn.png) | [picture](pictures/TodayExcused-dusk.png) | [picture](pictures/TodayExcused-plain.png) | [outline](outlines/TodayExcused.txt) |
| Today · Friday | [picture](pictures/TodayFriday-dawn.png) | [picture](pictures/TodayFriday-dusk.png) | [picture](pictures/TodayFriday-plain.png) | [outline](outlines/TodayFriday.txt) |

<details><summary><b>Today: what changed</b></summary>

1. The next action is on the first screen. Finished actions fold into one line ("7 done") and the next one gets its own card with a big tick.
2. One timeline: time on the left, action, tick on the right. A prayer is one row, not a heading plus a row. "Must do" is a warm pill beside the action, so it stands out without shouting (changed on 22 Dec after feedback: it was plain grey).
3. The arc is the day. The line fills as time passes, each prayer shows its exact time and gets a tick when prayed, and the sun is labelled "Now". Labels sit beside their dots, never on them.
4. One count ("7 of 13 done · 4 more for 80%"), one date form ("Tue 22 Dec"), one time form ("9:00am").
5. After 11:00pm the screen gives the result, what was not done and when tomorrow starts. A new member's first evening leads with the welcome.
6. Family shows each person's % during the day and the result once the day is closed.

</details>

<details><summary><b>Excused day and Friday: what changed</b></summary>

Excused day (a sister's excused days)
1. The date line says "Excused day", and a strip under the dial says until when, that the streak is safe, and has "End now".
2. Each prayer row reads "Remember Allaah" with the prayer's time under it. That is what the app asks today.
3. The actions she set aside sit in their own greyed list, "Paused while you're excused", with no tick and one line saying they come back.
4. The count is only what counts today (4 of 8).

Friday
1. The date line says "Jumu'ah", and the dial's midday point is "Jumu'ah" with its time.
2. The next card reads "Jumu'ah" with "12:42pm · or Dhuhr" under it. Nothing else moves.

To confirm: "End now" as a button on the strip; "Paused while you're excused" for the list the app calls "Set aside for excused days".

</details>

<details><summary><b>Today: choices to confirm</b></summary>

- No missed-day deadline notice on Today. Taken out on 22 Dec as you asked.
- The four round shortcuts (Voice note, Close your day, Family, Qur'an) are gone. Close your day is a row in the list and Family is the strip.
- Streak, XP and belt stay, on one line.
- Names, numbers and times are samples.

</details>

## Qur'an home and Mushaf

![Qur'an home and Mushaf, Dawn](sheets/quran.png)

| Board | Dawn | Dusk | Plain | Measured |
|---|---|---|---|---|
| Qur'an home | [picture](pictures/QuranHome-dawn.png) | [picture](pictures/QuranHome-dusk.png) | [picture](pictures/QuranHome-plain.png) | [outline](outlines/QuranHome.txt) |
| Mushaf | [picture](pictures/QuranReader-dawn.png) | [picture](pictures/QuranReader-dusk.png) | [picture](pictures/QuranReader-plain.png) | [outline](outlines/QuranReader.txt) |

<details><summary><b>Qur'an home: what changed</b></summary>

1. One job first: "Continue from page 134" is the solid button. "Log pages read elsewhere" is a full-width outlined button right under it, so it is hard to miss but still second.
2. Nothing sits on the skyline. The words end above the rooftops and the first card starts below them.
3. "Last 7 days" shows the habit at a glance: filled is read, dashed is a day with none.
4. Memorising is one card with the next step named ("Practise verse 13"), then Revision with a DUE tag.
5. The circle fits five people in one row, with pages this week under each name, and every heading has something under it.
6. "Verses" everywhere, never "ayat" or codes like 1:2.

</details>

<details><summary><b>Mushaf: what changed</b></summary>

1. Dusk gets a dark page with warm text and gold marks. Today it stays white.
2. Next is on the left and Previous on the right, as the pages turn, and the two buttons match.
3. One tool bar of five, each 60 px high: Bookmark, Meaning, Listen, Memorise, Focus. Listen opens the reciter choice itself.
4. The Arabic is the app's own sample page 604, word for word, set in Amiri here. The app keeps its Hafs font.

</details>

## Community

![Community, Dawn](sheets/community.png)

| Board | Dawn | Dusk | Plain | Measured |
|---|---|---|---|---|
| Community feed | [picture](pictures/CommunityFeed-dawn.png) | [picture](pictures/CommunityFeed-dusk.png) | [picture](pictures/CommunityFeed-plain.png) | [outline](outlines/CommunityFeed.txt) |
| Community › Family | [picture](pictures/CommunityFamily-dawn.png) | [picture](pictures/CommunityFamily-dusk.png) | [picture](pictures/CommunityFamily-plain.png) | [outline](outlines/CommunityFamily.txt) |
| Community › Voice notes | [picture](pictures/CommunityVoices-dawn.png) | [picture](pictures/CommunityVoices-dusk.png) | [picture](pictures/CommunityVoices-plain.png) | [outline](outlines/CommunityVoices.txt) |
| Community › a post | [picture](pictures/CommunityPost-dawn.png) | [picture](pictures/CommunityPost-dusk.png) | [picture](pictures/CommunityPost-plain.png) | [outline](outlines/CommunityPost.txt) |
| Community › New post | [picture](pictures/CommunityNew-dawn.png) | [picture](pictures/CommunityNew-dusk.png) | [picture](pictures/CommunityNew-plain.png) | [outline](outlines/CommunityNew.txt) |
| Community › Seasons | [picture](pictures/CommunitySeasons-dawn.png) | [picture](pictures/CommunitySeasons-dusk.png) | [picture](pictures/CommunitySeasons-plain.png) | [outline](outlines/CommunitySeasons.txt) |

<details><summary><b>Community: what changed</b></summary>

Built on your feed design of 20 Dec (photo posts like Instagram, text posts like LinkedIn, coloured tags).

1. Two levels instead of nine chips: Feed, Family, Voice notes and Seasons are tabs that fit a phone. Under Feed, five kinds of post.
2. Family is the family itself: who needs you first (red, with the button to act), then everyone's % in colour, then the chat as a conversation.
3. Voice notes is a player: play, see how long, change speed. Delete lives under the three dots on your own.
4. One composer on every feed screen. Announcements are pinned, not a chip.
5. Line icons only, no emoji. "Allaah" as you decided.

Seasons, a post with its comments and New post are further down the canvas.

</details>

<details><summary><b>A post, New post, Seasons: what changed</b></summary>

1. Post: comments are the same bubbles as on the feed, with name, time, Reply and a heart. A reply sits under the comment it answers, and the author is tagged.
2. One word for one thing: "Comments" and "Write a comment…". "Reply" only for answering a comment.
3. The comment box is one row above the tab bar. Send is grey until you type.
4. New post opens as "New post", with the four kinds as one-tap buttons. The prompt follows the kind ("What went well?" for a win).
5. "Post without my name" is a switch, on only when you pick Rant.
6. One prompt, no character counter, and "Add photos" is a button.
7. Seasons: your place is the big number, with points, days left and what it takes to move up. The table shows the top three and the people around you.

To confirm: "Share my place" and "4 more to pass Zainab" are new. The table lists other members by name with their points.

</details>

## You

![You, Dawn](sheets/you.png)

| Board | Dawn | Dusk | Plain | Measured |
|---|---|---|---|---|
| You | [picture](pictures/YouHome-dawn.png) | [picture](pictures/YouHome-dusk.png) | [picture](pictures/YouHome-plain.png) | [outline](outlines/YouHome.txt) |
| You · admin | [picture](pictures/YouAdmin-dawn.png) | [picture](pictures/YouAdmin-dusk.png) | [picture](pictures/YouAdmin-plain.png) | [outline](outlines/YouAdmin.txt) |
| You · new member | [picture](pictures/YouNew-dawn.png) | [picture](pictures/YouNew-dusk.png) | [picture](pictures/YouNew-plain.png) | [outline](outlines/YouNew.txt) |
| You › Coins | [picture](pictures/YouCoins-dawn.png) | [picture](pictures/YouCoins-dusk.png) | [picture](pictures/YouCoins-plain.png) | [outline](outlines/YouCoins.txt) |
| You › Membership · paid | [picture](pictures/YouMembership-dawn.png) | [picture](pictures/YouMembership-dusk.png) | [picture](pictures/YouMembership-plain.png) | [outline](outlines/YouMembership.txt) |
| You › Membership · free trial | [picture](pictures/YouTrial-dawn.png) | [picture](pictures/YouTrial-dusk.png) | [picture](pictures/YouTrial-plain.png) | [outline](outlines/YouTrial.txt) |
| You › Leave and grace | [picture](pictures/YouGrace-dawn.png) | [picture](pictures/YouGrace-dusk.png) | [picture](pictures/YouGrace-plain.png) | [outline](outlines/YouGrace.txt) |
| You › History and insights | [picture](pictures/YouHistory-dawn.png) | [picture](pictures/YouHistory-dusk.png) | [picture](pictures/YouHistory-plain.png) | [outline](outlines/YouHistory.txt) |
| You › Medals and certificates | [picture](pictures/YouMedals-dawn.png) | [picture](pictures/YouMedals-dusk.png) | [picture](pictures/YouMedals-plain.png) | [outline](outlines/YouMedals.txt) |
| You › Settings | [picture](pictures/YouSettings-dawn.png) | [picture](pictures/YouSettings-dusk.png) | [picture](pictures/YouSettings-plain.png) | [outline](outlines/YouSettings.txt) |
| You › Invite a friend | [picture](pictures/YouInvite-dawn.png) | [picture](pictures/YouInvite-dusk.png) | [picture](pictures/YouInvite-plain.png) | [outline](outlines/YouInvite.txt) |
| You › Admin tools | [picture](pictures/YouAdminTools-dawn.png) | [picture](pictures/YouAdminTools-dusk.png) | [picture](pictures/YouAdminTools-plain.png) | [outline](outlines/YouAdminTools.txt) |
| You › Membership › Choose your plan | [picture](pictures/YouPlans-dawn.png) | [picture](pictures/YouPlans-dusk.png) | [picture](pictures/YouPlans-plain.png) | [outline](outlines/YouPlans.txt) |
| You › Membership › Cancel | [picture](pictures/YouCancel-dawn.png) | [picture](pictures/YouCancel-dusk.png) | [picture](pictures/YouCancel-plain.png) | [outline](outlines/YouCancel.txt) |
| You › Settings › Delete my account | [picture](pictures/YouDelete-dawn.png) | [picture](pictures/YouDelete-dusk.png) | [picture](pictures/YouDelete-plain.png) | [outline](outlines/YouDelete.txt) |
| You › Leave and grace › Comeback mode | [picture](pictures/YouComeback-dawn.png) | [picture](pictures/YouComeback-dusk.png) | [picture](pictures/YouComeback-plain.png) | [outline](outlines/YouComeback.txt) |
| You › Leave and grace › Request a pause | [picture](pictures/YouPause-dawn.png) | [picture](pictures/YouPause-dusk.png) | [picture](pictures/YouPause-plain.png) | [outline](outlines/YouPause.txt) |
| You › Medals › Certificate | [picture](pictures/YouCertificate-dawn.png) | [picture](pictures/YouCertificate-dusk.png) | [picture](pictures/YouCertificate-plain.png) | [outline](outlines/YouCertificate.txt) |
| You › How-to videos | [picture](pictures/YouHowTo-dawn.png) | [picture](pictures/YouHowTo-dusk.png) | [picture](pictures/YouHowTo-plain.png) | [outline](outlines/YouHowTo.txt) |

<details><summary><b>You: what changed</b></summary>

1. The top of the screen keeps the app's own design, as you asked on 22 Dec: the centred avatar with its ring, the stat strip (day streak, XP, belt), the rounded day boxes and the belt card.
2. The week card now reads "Last 7 days" and ends on today, so it is never nearly empty on a Monday. Same boxes: a tick for a day on track, the orange outline for today.
3. Your buddy is its own card, not a row that looks broken when there is no buddy.
4. The menu is three short groups with an icon each (Your account, Your record, Help and settings), not one list of nine. Every row is still here.
5. Each row leads with its live fact: "40 coins", "Paid to 14 Jan", "2 leave days", "2 earned".
6. An admin gets one "Admin tools" row with a count. The eleven tools and two videos open from there.
7. Sign out is a real button.

</details>

<details><summary><b>You: choices to confirm</b></summary>

- Row descriptions are shorter so the live fact fits on one line.
- "Start a Space" is not drawn: members should not see the word "Space". It needs a name.
- Names and numbers are samples, the same member as on Today.

The screens behind the menu are drawn at the bottom of the canvas.

</details>

<details><summary><b>Screens behind You: what changed</b></summary>

1. Every screen opens with its one fact, big, over the sky: 40 coins, what you pay and until when, 2 leave days, 81% on track, 2 medals, 50 coins for a friend.
2. Coins: each reward shows how far you are from it. "How you earn coins" includes a friend who pays. "Earned and spent" says why, four rows at a time.
3. Membership: what is paid, the next payment with its date and card, and a receipt on every payment. In the free trial: days left, the date of the first payment, and what happens if you don't pay.
4. Leave and grace: a booked day is its own card with "Cancel leave". One list, "What you can do", where every row opens. The missed-day rule is one full sentence.
5. History: the same stat strip as You, the month as day boxes with a key you can see, and months as rows with a bar instead of a table.
6. Medals and certificates are one screen. An earned medal opens its certificate.
7. Settings: four short groups. A change saves by itself and says "Saved".
8. Invite: "Share on WhatsApp" is the main button, with "Copy link" under it.
9. Admin tools: what is waiting comes first, with counts. The rest sits in four small groups, and the two videos have a play icon.

</details>

<details><summary><b>Screens behind You: choices to confirm</b></summary>

- Free trial: "Ticking stops on Wed 30 Dec, until you pay" is my reading of the rule. Please check the wording and the dates.
- "A new card is checked with a 50 naira payment" restates today's line. It should say what happens to the 50.
- "Your groups" replaces "Your Spaces".
- Reward names, admin counts, friends and amounts are samples.

Plans, Cancel, Delete my account, Comeback mode, Pause, a certificate and How-to videos are one row down.

</details>

<details><summary><b>More screens behind You</b></summary>

1. Choose your plan: four choices as one list, each with its price for a month and what it saves. The button says the amount.
2. Cancel: the charge is the big number, with how it adds up and what happens next. "Keep my membership" is the main button. "Before you go" offers a pause or Comeback mode: that part is my suggestion.
3. Delete my account: says what goes, with real numbers, and puts "Download my data" before the confirm box.
4. Comeback mode: tick up to 3 of today's actions. When 3 are chosen the rest go quiet. The bar says which days it runs.
5. Request a pause: start day and length give the dates in one line, with the day you are back.
6. Certificate: the paper is the screen, with Share and Save under it.
7. How-to videos: member videos first, admin videos apart, and a "Watched" mark (new).

To confirm: plan prices, the charge for each day and the "Watched" mark are samples or suggestions. Pause now says "1 to 30 days. An admin approves it", as the app does today.

</details>

## Goals

![Goals, Dawn](sheets/goals.png)

| Board | Dawn | Dusk | Plain | Measured |
|---|---|---|---|---|
| Goals · this month | [picture](pictures/GoalsMonth-dawn.png) | [picture](pictures/GoalsMonth-dusk.png) | [picture](pictures/GoalsMonth-plain.png) | [outline](outlines/GoalsMonth.txt) |
| Goals · last day of the month | [picture](pictures/GoalsLast-dawn.png) | [picture](pictures/GoalsLast-dusk.png) | [picture](pictures/GoalsLast-plain.png) | [outline](outlines/GoalsLast.txt) |
| Goals › one goal | [picture](pictures/GoalsOne-dawn.png) | [picture](pictures/GoalsOne-dusk.png) | [picture](pictures/GoalsOne-plain.png) | [outline](outlines/GoalsOne.txt) |
| Goals › Year | [picture](pictures/GoalsYear-dawn.png) | [picture](pictures/GoalsYear-dusk.png) | [picture](pictures/GoalsYear-plain.png) | [outline](outlines/GoalsYear.txt) |
| New goal · step 1 | [picture](pictures/GoalsNew1-dawn.png) | [picture](pictures/GoalsNew1-dusk.png) | [picture](pictures/GoalsNew1-plain.png) | [outline](outlines/GoalsNew1.txt) |
| New goal · step 2 | [picture](pictures/GoalsNew2-dawn.png) | [picture](pictures/GoalsNew2-dusk.png) | [picture](pictures/GoalsNew2-plain.png) | [outline](outlines/GoalsNew2.txt) |
| New goal · more options open | [picture](pictures/GoalsNew3-dawn.png) | [picture](pictures/GoalsNew3-dusk.png) | [picture](pictures/GoalsNew3-plain.png) | [outline](outlines/GoalsNew3.txt) |
| Edit goal · changes closed | [picture](pictures/GoalsEdit-dawn.png) | [picture](pictures/GoalsEdit-dusk.png) | [picture](pictures/GoalsEdit-plain.png) | [outline](outlines/GoalsEdit.txt) |
| Plan January · last day | [picture](pictures/GoalsPlan-dawn.png) | [picture](pictures/GoalsPlan-dusk.png) | [picture](pictures/GoalsPlan-plain.png) | [outline](outlines/GoalsPlan.txt) |
| Goals › Month review | [picture](pictures/GoalsReview-dawn.png) | [picture](pictures/GoalsReview-dusk.png) | [picture](pictures/GoalsReview-plain.png) | [outline](outlines/GoalsReview.txt) |
| Goals › Archive | [picture](pictures/GoalsArchive-dawn.png) | [picture](pictures/GoalsArchive-dusk.png) | [picture](pictures/GoalsArchive-plain.png) | [outline](outlines/GoalsArchive.txt) |

<details><summary><b>Goals: what changed</b></summary>

1. The big number now says whether you are on pace. A mark on the bar shows today, and one line says it: "On pace · 68% of the month has gone".
2. Each goal says where it stands in words: "2 days behind · still in reach", "Ahead by 10", "On pace". The goal that needs you comes first.
3. The pillar colour is on each goal (the dot and the ring), so the legend at the bottom is gone.
4. "Add a goal" is a full-width outlined button.
5. "Review December" is not the main button with 9 days left. It waits under "Coming up" with its opening time. On the last day (third board) it becomes the solid button, with "Plan January" outlined under it.
6. One goal opened: the month as day boxes, the same shape as the day boxes on You. Then the daily action and your reason. "Edit" says when it opens instead of looking open.
7. Year: one number for the year, a bar for each month, your year goals, and Wrapped as the button.

</details>

<details><summary><b>Goals: choices to confirm</b></summary>

- Year goals as a list: agreed on 22 Dec. The app already saves year goals, but shows the list only when share cards are on. The build is to show it always.
- "Ahead" and "behind" compare what is done with how much of the month has gone.
- Weekly review is left out until it is switched on. Today it opens a dead end.
- Names and numbers are samples, the same member as on Today.

New goal, Edit goal and Plan January are two rows down.

Month review and Archive are at the bottom of the canvas.

</details>

<details><summary><b>New goal, Edit and Plan: what changed</b></summary>

1. New goal is two short steps instead of one long page: the goal, then the daily action.
2. The target is a number you can type, with minus and plus beside it. "Counting what?" is its own box.
3. The action asks two things: what, and how often. Everything else waits under "More options", and that row says what it is set to.
4. Plain words: "Each tick counts as 1 day toward your 7 days", "Must do", "Skip on excused days", "This goal starts tomorrow, Wed 23 Dec."
5. A preview shows the action as it will look on Today.
6. Edit goal while changes are closed: the reason is at the top, the goal is plain text, and the only control is the one that works ("Add an action").
7. Plan January: each goal shows its December result. Keep, Change and Drop are one control with your choice filled in. The count sits above the Confirm button.

</details>

<details><summary><b>New goal, Edit and Plan: choices to confirm</b></summary>

- "Skip on excused days: on a day you are excused, this is left off your list." Please check this says what the rule does.
- The ideas under "Your goal" are examples. The app has its own templates for each pillar.
- Plan January is drawn open, on the last day. Before that it is a locked row on Goals with its opening time.

Not drawn yet: Month review, Archive.

</details>

<details><summary><b>Month review and Archive</b></summary>

1. Month review opens with the verdict: 3 of 4 goals hit. Each goal carries HIT or NOT HIT and how far it got.
2. The three questions sit in one card. "Save review" stays at the bottom with its +50 XP, and "Share my month" under it.
3. Archive opens with all past months in one figure, then a row for each month: targets reached, goals hit, and whether it was reviewed.

To confirm: the Archive summary ("24 of 31 goals hit in 9 months") is new.

</details>

## Grow: Learn and Money

![Grow: Learn and Money, Dawn](sheets/grow.png)

| Board | Dawn | Dusk | Plain | Measured |
|---|---|---|---|---|
| Grow › Learn | [picture](pictures/LearnHome-dawn.png) | [picture](pictures/LearnHome-dusk.png) | [picture](pictures/LearnHome-plain.png) | [outline](outlines/LearnHome.txt) |
| Grow › Learn · no course yet | [picture](pictures/LearnEmpty-dawn.png) | [picture](pictures/LearnEmpty-dusk.png) | [picture](pictures/LearnEmpty-plain.png) | [outline](outlines/LearnEmpty.txt) |
| Grow › Money | [picture](pictures/MoneyHome-dawn.png) | [picture](pictures/MoneyHome-dusk.png) | [picture](pictures/MoneyHome-plain.png) | [outline](outlines/MoneyHome.txt) |
| Grow › Money · over budget | [picture](pictures/MoneyOver-dawn.png) | [picture](pictures/MoneyOver-dusk.png) | [picture](pictures/MoneyOver-plain.png) | [outline](outlines/MoneyOver.txt) |
| Money › Monthly plan | [picture](pictures/MoneyPlan-dawn.png) | [picture](pictures/MoneyPlan-dusk.png) | [picture](pictures/MoneyPlan-plain.png) | [outline](outlines/MoneyPlan.txt) |
| Money › Add a transaction | [picture](pictures/MoneyAdd-dawn.png) | [picture](pictures/MoneyAdd-dusk.png) | [picture](pictures/MoneyAdd-plain.png) | [outline](outlines/MoneyAdd.txt) |
| Learn › A course | [picture](pictures/LearnCourse-dawn.png) | [picture](pictures/LearnCourse-dusk.png) | [picture](pictures/LearnCourse-plain.png) | [outline](outlines/LearnCourse.txt) |
| Learn › Add a course | [picture](pictures/LearnAdd-dawn.png) | [picture](pictures/LearnAdd-dusk.png) | [picture](pictures/LearnAdd-plain.png) | [outline](outlines/LearnAdd.txt) |
| Money › Money goals | [picture](pictures/MoneyGoals-dawn.png) | [picture](pictures/MoneyGoals-dusk.png) | [picture](pictures/MoneyGoals-plain.png) | [outline](outlines/MoneyGoals.txt) |
| Money › Zakat check | [picture](pictures/MoneyZakat-dawn.png) | [picture](pictures/MoneyZakat-dusk.png) | [picture](pictures/MoneyZakat-plain.png) | [outline](outlines/MoneyZakat.txt) |

<details><summary><b>Learn and Money: what changed</b></summary>

Learn
1. Same shape as Qur'an home: one number, one solid button ("Continue: Grouping data") and one outlined button under it.
2. This week's lessons are on the first screen, with today's marked.
3. "Add a course" is a full-width outlined button. Today there is no way to add a second course.
4. No course yet: a headline, one button and three steps, instead of an empty strip of sky.

Money
5. "Left to spend" is the number, with what it means per day.
6. An overspent month says "Over budget by" in red. Today it reads as money left.
7. The month changes with arrows at the top, not a dropdown further down.
8. Budget, Plan, Money goals and Zakat check are one list with a live fact each, not three small buttons.
9. The budgets closest to their limit come first, and the saving goal shows its progress.
10. The naira sign is drawn at the same weight as the digits.

</details>

<details><summary><b>Learn and Money: choices to confirm</b></summary>

- "18,450 a day" (what is left divided by the days left, today included): agreed on 22 Dec.
- "Change December's budget" on an overspent month: agreed on 22 Dec. It opens Monthly plan, drawn further down.
- Courses, names and amounts are samples.

A course, Add a course, Money goals and Zakat check are at the bottom of the canvas.

</details>

<details><summary><b>Monthly plan and Add a transaction: what changed</b></summary>

1. Budget and Plan are one screen, "Monthly plan": how the month is going, then three numbers (spending limit, expected income, savings target) and one Save button. "Change December's budget" opens this.
2. Each budget is a row with its bar and a pencil to change it. The ones closest to their limit come first.
3. Add a transaction: the amount is the big number. "What was it for?" is the same list as the budgets, and it says what is left in that budget.
4. "Today", "Yesterday" or "Pick a day", instead of a date box.

Amounts are samples.

</details>

<details><summary><b>Learn and Money: more screens</b></summary>

1. A course: lessons done, big, with the date you are on pace for. "Continue" is the main button and "Log study time" is under it. Study plan, other weeks and dates are short rows instead of folded sections.
2. Add a course: three cards (the course, study days, lessons). Study days are seven buttons. The bar repeats what will be saved.
3. Money goals: the total saved first, then a card for each goal saying if it is on pace. Finished goals move to "Done".
4. Zakat check: the answer first, then what you typed, then how it was worked out in three rows. It says it is an estimate, not a ruling.

To confirm: "on pace for" dates on money goals need a target date for each goal, which the app does not ask for today. Goals, prices and amounts are samples.

</details>

## Tablet and laptop widths

Same parts as the phone boards, laid out wider. Nothing new is added. The rules are in the two notes under the table.

![Tablet and laptop widths](sheets/wide.png)

| Board | Dawn | Dusk | Plain | Measured |
|---|---|---|---|---|
| Community feed, tablet (820) | [picture](pictures/CommunityFeedTablet-dawn.png) | [picture](pictures/CommunityFeedTablet-dusk.png) | [picture](pictures/CommunityFeedTablet-plain.png) | [outline](outlines/CommunityFeedTablet.txt) |
| Community › Family, tablet (820) | [picture](pictures/CommunityFamilyTablet-dawn.png) | [picture](pictures/CommunityFamilyTablet-dusk.png) | [picture](pictures/CommunityFamilyTablet-plain.png) | [outline](outlines/CommunityFamilyTablet.txt) |
| Community › Voice notes, tablet (820) | [picture](pictures/CommunityVoicesTablet-dawn.png) | [picture](pictures/CommunityVoicesTablet-dusk.png) | [picture](pictures/CommunityVoicesTablet-plain.png) | [outline](outlines/CommunityVoicesTablet.txt) |
| Community feed, laptop (1440) | [picture](pictures/CommunityFeedLaptop-dawn.png) | [picture](pictures/CommunityFeedLaptop-dusk.png) | [picture](pictures/CommunityFeedLaptop-plain.png) | [outline](outlines/CommunityFeedLaptop.txt) |
| Community › Family, laptop (1440) | [picture](pictures/CommunityFamilyLaptop-dawn.png) | [picture](pictures/CommunityFamilyLaptop-dusk.png) | [picture](pictures/CommunityFamilyLaptop-plain.png) | [outline](outlines/CommunityFamilyLaptop.txt) |
| Community › Voice notes, laptop (1440) | [picture](pictures/CommunityVoicesLaptop-dawn.png) | [picture](pictures/CommunityVoicesLaptop-dusk.png) | [picture](pictures/CommunityVoicesLaptop-plain.png) | [outline](outlines/CommunityVoicesLaptop.txt) |
| Today, tablet (820) | [picture](pictures/TodayTablet-dawn.png) | [picture](pictures/TodayTablet-dusk.png) | [picture](pictures/TodayTablet-plain.png) | [outline](outlines/TodayTablet.txt) |
| You, tablet (820) | [picture](pictures/YouTablet-dawn.png) | [picture](pictures/YouTablet-dusk.png) | [picture](pictures/YouTablet-plain.png) | [outline](outlines/YouTablet.txt) |
| Qur'an home, tablet (820) | [picture](pictures/QuranHomeTablet-dawn.png) | [picture](pictures/QuranHomeTablet-dusk.png) | [picture](pictures/QuranHomeTablet-plain.png) | [outline](outlines/QuranHomeTablet.txt) |
| Today, laptop (1440) | [picture](pictures/TodayLaptop-dawn.png) | [picture](pictures/TodayLaptop-dusk.png) | [picture](pictures/TodayLaptop-plain.png) | [outline](outlines/TodayLaptop.txt) |
| You, laptop (1440) | [picture](pictures/YouLaptop-dawn.png) | [picture](pictures/YouLaptop-dusk.png) | [picture](pictures/YouLaptop-plain.png) | [outline](outlines/YouLaptop.txt) |
| Qur'an home, laptop (1440) | [picture](pictures/QuranHomeLaptop-dawn.png) | [picture](pictures/QuranHomeLaptop-dusk.png) | [picture](pictures/QuranHomeLaptop-plain.png) | [outline](outlines/QuranHomeLaptop.txt) |

<details><summary><b>Tablet and laptop: the rules</b></summary>

Nothing new is added. Every part is one already on the phone boards, laid out wider.

Tablet (drawn at 820)
1. One column, 680 wide, in the middle. The sky and the tab bar run the full width.
2. The tab bar stays at the bottom, as on a phone.
3. Posts become cards, because they no longer touch the edges. A photo is 420 tall and cropped, so one photo doesn't fill the screen.

Laptop (drawn at 1440)
1. The five tabs move to a rail on the left, 240 wide, as the admin pages already do. There is no tab bar.
2. The page is 1,072 wide beside the rail: a main column and a side column.
3. Feed: the composer, the filter and the posts are the main column (640). Your family and the announcement sit beside them (368). The family is a list here, not a row of circles.
4. Family: the count and the members on the left, the chat on the right, with the message box under the last message.
5. Voice notes: two cards across.

To confirm: where laptop starts. I suggest 1,100, so a tablet on its side gets the rail too. The rail shows "We Move Tomorrow" in words; the logo goes there.

</details>

<details><summary><b>Pages with a dial or a profile at the top</b></summary>

Nothing new is added. Every part is one already on the phone boards.

1. The top of the phone page becomes a panel on the left, at its phone size, with the sky and the skyline inside it. The sky picture is drawn for a phone, so it is not stretched across a wide screen.
2. Tablet: two columns, 390 and 366. Laptop: 408 and 600, beside the rail.
3. Today: the dial, then your buddy and your family, on the left. Done, Next and the list on the right, so the dial stays in view while you tick.
4. You: profile, Last 7 days and the belt on the left. Your buddy, the three groups and Sign out on the right.
5. Qur'an home: your khatm with its two buttons, then Last 7 days, on the left. Memorising and your circle on the right.
6. The page title, the bell and your picture stay at the top, on the page colour.

To confirm: on a laptop the left column could stay in place while the right one scrolls. I have drawn it as one page.

</details>

