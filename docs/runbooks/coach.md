# Running the coach ("Plan with me")

Everything is off by default. Four things must be in place before anyone sees it: the Worker's address in the build, the flag, the switch for calls, and the person on the list. Muheez says when. How it works: `docs/engineering/coach-plan.md`.

## Before it can open in production
1. The person to contact in distress is right: `DISTRESS_CONTACT` in `src/lib/coachWords.ts` (Muheez, on `MUHEEZ_PHONE`, his own phone).
2. `ANTHROPIC_API_KEY` is saved in the GitHub environment `production`. It has its own monthly limit at Anthropic too.
3. The database update is live.
4. Run **Workers**, target `production`, only `coach`. It ends with the Worker's address and a health check: `service_key`, `model` and `version` are all true.
5. Add `coach` to the repository variable `LIVE_WORKERS` and deploy main. From then the Privacy page has the coach's words, so do it on the night the coach opens and not before.

## Open it to the owner alone (26 Dec)
Run **go-live**, step `oneoff`, `coach-open-owner.sql`. It puts the Space's owner on the list, and turns on the calls and the flag. It sets production's part of the testing pot, $5. `coach-close.sql` closes it for everyone.

## The testing pot: $15 for everything together
It has three parts: about $1.60 already spent on the made-up conversations, $5 for the owner in production (`coach-open-owner.sql`) and $8 on staging: $2 for the walks together (`scripts/staging/coach-database/open.sql`), the rest for made-up conversations. Each database only counts its own calls, and the made-up conversations count in neither, so check the real total by hand on the Anthropic console before another full run. Every walk counts towards staging's part, and `open.sql` refuses when less than 50 cents of it is left. If other test runs are to come out of it, lower the number there.

## Open it to more people
Nobody sees it unless they're on `private.coach_people`. Names and ids stay out of the repo: use a private script. Taking somebody off stops it for them at once, and they can still stop and delete in You › Settings.
```sql
insert into private.coach_people (user_id) values ('<their id>') on conflict do nothing;
delete from private.coach_people where user_id = '<their id>';
```
When it goes live, with the monthly limit:
```sql
-- The agreed monthly limit, in millionths of a dollar. The database refuses more than its own ceiling.
update private.coach_settings set budget_micros = <the agreed limit>, budget_period = 'month', max_members = 35;
update private.coach_settings set calls_on = true;
update public.platform_flags set enabled = true where key = 'coach';
```

## "This answer isn't right"
A member can tell the group's owner that an answer was wrong. It has its own flag, and doesn't use the model or the budget. Muheez says when.
1. Its database update is live (Migrations, after the coach's own). It isn't part of `coach-database`.
2. Run **Workers**, target `production`, only `coach`.
3. The app is live from main. Every build that has the coach (`coach` in `LIVE_WORKERS`) has the button and its words on the Privacy page: nothing to set by hand. The repository variable `COACH_REPORT_OFF` = `true` takes both out of the next production build.
4. Run **go-live**, step `oneoff`, `coach-report-on.sql`. Until then nobody sees the button.

The owner reads them in Admin → Problems, under "Coach answers". Admins don't see that part or its count. The owner's page never says who sent one, so please don't look it up in the database. The owner's evening notice counts them with the other problems, with no words.

**To stop it: first read what's there** (Admin → Problems → Coach answers, on the owner's account). Then run `coach-report-off.sql` the same way. The button goes, nothing more can be sent, and the owner's part goes with it. What's there is still deleted after 30 days, and shows again only if this is turned back on in time. The run says how many weren't handled.
- **To take its database update out:** `scripts/oneoff/2026-12-30-coach-reports-undo.sql`, after the undo of #987. It keeps every report, so read its first lines: while it's undone, nothing deletes them until you run `coach-reports-overdue.sql`.

**When more than a few people have the coach:** take "Only a few people have the coach for now…" off the sheet (`src/routes/goals/CoachReport.tsx`).

## Past goals: "Use how my past goals went"
A second switch for each member, off until they turn it on. It has its own flag, its own words to agree to, and its own version. Muheez says when.
1. Its database update is live (Migrations, after the coach's own). It isn't part of `coach-database`, and testing the conversations doesn't need it.
2. Run **Workers**, target `production`, only `coach`.
3. The app is live from main. Every build that has the coach (`coach` in `LIVE_WORKERS`) has the switch and its words on the Privacy page: nothing to set by hand. The repository variable `COACH_PAST_OFF` = `true` takes both out of the next production build.
4. Run **go-live**, step `oneoff`, `coach-past-on.sql`. Until then nobody sees it.

**To stop it:** `coach-past-off.sql`, the same way. Nothing is offered or sent from then on, also in a chat that's open, and the coach goes on without it. Each member's choice stays as it was.

**If its words change:** change them, raise `PAST_VERSION` (`src/lib/coachPast.ts`) and `private.coach_settings.past_version` together. It's then off for everyone until they agree again. The coach's own agreement isn't touched.

## The simulator's sums: "Use what the simulator worked out"

Built, and off everywhere (GOAL-SIM 3). It rests on past goals and on the Goal Simulator's third part: turning past goals off turns it off, and turning past goals on again needs a new yes for this one. For each goal the member ticks, one line goes with the first message: its name, about how much by the end of the year, and the day their app worked that out. Never how often they keep it, a day, a pause, a prayer, money or weight. The model may repeat a sum, never change it, promise it, or make an action of it (`changesSums` in `src/lib/coachSums.ts`).

**Opening it (Muheez's yes, and the wording on its sheet is Muheez's too):** each step works alone, and nothing is sent until the last.

1. Its database update, `20270223032000`, after past goals' (`20270222998000`) and the goal history's (`20270223031000`). It stops with a clear message if either is missing.
2. The Worker, with `COACH_SIMULATOR = "true"` in `workers/coach/wrangler.toml` for that environment. Until then the Worker drops the lines quietly, so this goes live before the app.
3. The app, built with `VITE_COACH_SUMS=true` beside `VITE_COACH_PAST` and the three simulator switches. The Privacy page then says so by itself.
4. `coach-sums-on.sql`. Until then nobody sees it.

**To stop it:** `coach-sums-off.sql`, or `COACH_SIMULATOR = "false"`. **To take it back altogether:** `coach-sums-off.sql`, then a build without `VITE_COACH_SUMS`, then `coach-sums-undo.sql`. **If its words change:** raise `SUMS_VERSION` and `private.coach_settings.sums_version` together.

## Stop it
- **Emergency stop, production:** **Go live** → `oneoff` → `coach-close.sql`. It does both of the lines below at once and writes it down in the audit log. Use this, not the lines by hand.
- **Only the calls:** `update private.coach_settings set calls_on = false;` Members read "The coach is closed for now". Goals, Today and the rest don't change. Distress still gets our message.
- **Hide it as well:** `update public.platform_flags set enabled = false where key = 'coach';` People who agreed can still stop and delete in You › Settings.

## Try the made-up conversations
Run **Workers**, target `staging`, only `coach-conversations`. It runs `workers/coach/evals/cases.ts` with staging's key, and the distress and under-18 cases once more with our own word lists off, so the model is tested alone. What our check refused is printed too. It stops at a limit. What was said is in the log and in an artifact for 14 days: everyone in it is made up. Do it after any change to the prompt, the checks or the model.

For past goals it's only `coach-past-conversations`: 30 conversations, at most $0.90. Take that off staging's `budget_micros` first, because they share the testing pot.

## Walk it from start to end on staging
Put the label `coach-walk` on the pull request (take it off and put it back to run again). **Coach walk on staging** then waits for that commit's preview, and made-up members go from the offer on Goals to a saved goal, Stop and a line of distress, at 390 and 1440 px, in Chromium and Safari's engine, with the real model. It also proves that somebody who isn't on the list gets nothing, and that nobody sees another member's chat. It needs the coach's Worker on staging. It opens the coach there itself and always closes it again (below), and it looks at the database before a browser starts: if the coach is closed after all, it stops at once and says why. The pictures are in the run's artifact, and the made-up members are deleted at the end.

## Closed on staging between walks
The coach's real update has been on staging since 26 December, with everything off, and it stays off. A walk opens it as its last step before the browsers start: the calls and the flag on, and staging's part of the testing pot. It closes it as soon as it ends, also when it fails or is cancelled: both off, and the budget as the update made it. What was spent stays counted. The log says how many people are on the list and what has been spent.

**If a walk died half way** (its step "Close the coach on staging again" didn't run): run **Workers**, target `staging`, only `coach-database`, database `close`. It can't do harm, and a second run changes nothing. Not while another walk is running: it would close that one's coach.

`apply` and `undo`, in the same place, put the update there by hand before the pull request merged. They refuse now. All of them refuse production.

The coach's database test (`coach.test.sql`) also runs on copies of staging and production. It starts from nothing by itself, inside a transaction that is undone, so an open coach, a walk in progress or calls already counted don't fail it.

## Somebody said twice that they're under 18
It stays closed for them. After somebody has checked that they're an adult:
```sql
update public.coach_consents set young = false where user_id = '<their id>';
```

## Look at it, without reading anyone's words
No screen or function shows a chat. These are counts only.
```sql
select result, count(*), round(sum(coalesce(cost_micros, reserved_micros)) / 1e6, 2) as dollars, percentile_cont(0.95) within group (order by ms) as ms_95
  from private.coach_calls where started_at > now() - interval '1 day' group by 1 order by 2 desc;
select count(*) filter (where stopped_at is null) as agreed, count(*) filter (where stopped_at is not null) as stopped from public.coach_consents;
```
- `cost_micros` empty means we couldn't tell what a call cost, so the most it could have cost stays counted.
- `rule_…` means our own check refused the reply twice. A few are normal. Many of one kind means the prompt needs work: run the made-up conversations again (`workers/coach/evals`).

## Change the agreement
If what is sent, who gets it or how long it's kept changes: change the words, raise `COACH_VERSION` and `private.coach_settings.consent_version` together, and everyone is asked again.
