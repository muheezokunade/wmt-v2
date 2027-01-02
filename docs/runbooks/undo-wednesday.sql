-- UNDO WEDNESDAY (Reviewer, #830 28 Dec 16:16): takes "Wednesday's release" back (it goes out on Thursday 31 December at
-- 00:30 Lagos, Reviewer 29 Dec 09:42; the name stays), highest number first, by calling
-- each update's own undo (none is copied here). Runs only by hand, with Muheez, staging first:
--
--   On production, by go-live's oneoff step (a file name in scripts/oneoff/, no variables), in this order:
--     undo-wednesday-everything.sql   all six updates back      (or)   undo-wednesday-solah.sql   only 997560, 997550, 997500
--     undo-wednesday-count.sql        the counts in AFTER IT, 2 and 3 (read-only)
--     undo-wednesday-recount.sql      with Muheez: the days closed under the Solah rule, closed again (AFTER IT, 3)
--   By hand (staging): psql "$DB" -v way=everything (or way=solah) -f docs/runbooks/undo-wednesday.sql
--
-- The six updates, newest first:
--   20270222997560 STORY-APART (#998)          scripts/oneoff/2027-01-story-apart-undo.sql
--   20270222997550 rules version  } (#987)       scripts/oneoff/2027-01-prayers-apart-undo.sql (takes back 997550, then 997500)
--   20270222997500 PRAYERS-APART  }
--   20270222997000 COACH-REPORT (#938)          scripts/oneoff/2026-12-30-coach-reports-undo.sql (refuses while #987 is in)
--   20270222996500 SAME-DATE (#1022)            scripts/oneoff/2027-01-same-date-undo.sql
--   20270222996000 PAUSE-FEE (#1015)            scripts/oneoff/2026-12-pause-fee-undo.sql
--
-- BEFORE THE FIRST LINE
--   1. The app goes back first, so nothing on a phone calls what this takes away. scripts/undo-wednesday/app-back.sh makes
--      that branch from main (everything or solah); scripts/undo-wednesday/app-prove.sh proves it builds, passes its tests
--      and names only functions the database has, before this page and after it. Deploy it, then run this page.
--      everything: the Pages site and the coach Worker go back to the deployment from before the release at 00:30 on
--        Thursday 31 December (main as it was then, with the sign-in release of 29 December). The app then reads only what this leaves.
--      solah: at least src/lib/history.ts and src/lib/adminMissed.ts (#987's undo names them: they call my_day_results and
--        admin_day_pcts, which go), with the rest of #992's and #998's screens; and #988's words, or Terms, Welcome and Our
--        rules keep saying the prayers stand apart from 1 January. app-back.sh takes #988 back whole (in Terms only #988's
--        own lines: #1015's stay). Welcome's "I commit" works either way (#987's undo says why).
--      everything, if the app isn't taken back whole: also PAUSE_FEE_RULE_FROM in src/lib/pauseRequests.ts to 2099-01-01
--        (#1015's undo), or the pause sheets keep saying a pause doesn't move the fee.
--   2. The prayers' date comes off with scripts/oneoff/prayers-apart-date-back.sql. This page runs it as STEP 0, but only
--      while no day from the date has closed in WMT: after that it refuses (prayers_apart_started), and #987's undo takes
--      the date away with its column anyway.
--   3. If the evening notice (prayers-apart-eve.sql) or the morning one has gone out, members were told of a rule that
--      now won't be there: tell them in the group's own words.
--   4. Read the coach reports that are waiting (the owner's page) before this: after it the owner can't open them.
--   5. 20270222997900 (#989), if it was ever applied, is undone first, by its own undo. This page stops if it finds it.
--   6. 20270222997590 (ADMIN-FORM), if it is in, is undone first, by its own undo (scripts/oneoff/2027-01-admin-form-undo.sql):
--      its two admin patches call private.compulsory_left, which 997500's undo takes away, so the Missed days list and
--      the Undo page would fail for every admin. This page stops if it finds them. (997570 and 997580 need nothing.)
--   7. 20270222997620 (FAMILY-WEEK), if it is in, is undone first, by its own undo (scripts/oneoff/2027-01-family-week-undo.sql):
--      its line in family_space reads space_settings.prayers_apart_from, which #987's undo takes away, so the Family page
--      and Today's family card would fail for every member. This page stops if it finds that line.
--   SOLAH. 20270222997597 (SOLAH-PERFECT), if it is in, is undone first, by its own undo
--      (scripts/oneoff/2027-01-solah-perfect-undo.sql): #987's undo finds its texts by word and refuses while that is in,
--      which would leave step 1 done and step 2 not. This page stops if it finds it.
--   ADMIN. 20270222997632 (ADMIN-DAY-WORDS), if it is in, is undone first, before 20270222997590, by its own undo
--      (scripts/oneoff/2027-01-admin-day-words-undo.sql): 997590's undo refuses while it is in. This page stops if it finds it.
--   BOARD. 20270222997635 (LEADERBOARD), if it is in, is undone first, by its own undo (scripts/oneoff/2027-01-leaderboard-undo.sql):
--      it reads private.day_prayers and private.prayers_apart_on, which #987's undo takes away. This page stops if it finds it.
--
-- HOW IT RUNS
--   Each undo is its own transaction, as its file is written: if one stops, everything before it stays undone and nothing
--   of that step has changed. Each step looks first at whether its update is still in, so running the page again goes on
--   from where it stopped. Each undo refuses if a function isn't exactly as its update left it (a later update touched it):
--   then stop and read before anything else. The schema_migrations lines stay, as Monday's undo left them: a later
--   release must not apply these files again by itself. To put one update back, its own undo file says how.
--
-- PROVED on Wednesday's database with made-up life in it (scripts/undo-wednesday/prove.sh, from the release's checkout):
-- members who ticked, missed, paused, paid late, sent a coach report and joined, after the updates and after the date was
-- set; then this page; then 1 to 4 January on the app as it was (a pause, a late payment, ticks every day, the closes).
--   * At the moment of the undo nobody owes anything new, no tick is lost, no day changes, no fee date moves (0 lines
--     differ, each way and at each moment below). Today opens for everyone afterwards, and every tick goes through.
--   * Afterwards: a pause moves the fee again (everything) or doesn't (solah); a late payment starts its month on the day
--     it's paid (everything) or keeps its date (solah). Days close by the old rule.
--   * The functions, grants, triggers and policies are then those of the release before: solah gives exactly main plus
--     996000, 996500 and 997000 (0 differences). Everything gives main, except what the undo files say they keep:
--     public.coach_reports with its rows and policy, and PAUSE-FEE's private.pause_fee_rule_from, pause_fee_days,
--     away_days_keep_fee, its pause_moves_fee, and its words in trial_payments and reactivate_member.
--   * Run a second time, every step is skipped. If a step stops, what came before it stays done and running the page again
--     goes on from that step (checked by making the coach's undo refuse, then letting it through).
--
-- WHAT CAN'T COME BACK
--   Solah (997500, 997550, 997560):
--   * A day closed under the rule keeps the status it was given: the undo recounts nothing. Example from the proof: every
--     prayer but Isha ticked, own actions all done, 7 of 8: missed under the rule (a prayer left), met under the old one.
--     Until it's closed again (AFTER, 3) that member owes the day's reflection note and pledge, and can't tick from 9am the
--     next morning until the note is done. Closed again, the day is met and what it asked goes.
--   * A day they couldn't tick because of that can't come back: closed again it is still missed (0 of 8). That is why the
--     Solah part has a last moment (WHEN NOT TO USE IT).
--   * Why a day was missed ("a prayer was left") goes: private.day_prayers and my_missed_reason are dropped with their rows.
--     So does who had the morning notice (private.prayers_apart_told).
--   * Rules accepted as '2027-01' (Welcome with the new words, from 31 December) stay '2027-01'. Someone who finished
--     Welcome is fine. Someone who accepted and didn't finish gets "Accept the covenant first." when they try: the old
--     functions know only '2026-12'. Going back one step and pressing "I commit" again records '2026-12' and they finish
--     (proved). AFTER, 2 counts them.
--   * The weekly story and the family averages go back to 80% for the weeks they show; nothing was stored.
--   Coach (997000): every report stays in public.coach_reports, unread by the app, and nothing deletes them (not 30 days,
--     not Stop): run coach-reports-overdue.sql every day while it's undone.
--   SAME-DATE (996500): a month it kept on its date stays on it. The next late payment starts on the day it's paid again.
--   PAUSE-FEE (996000): a pause made while it was on never moves the fee, then or later; ending or cancelling it moves
--     nothing. New pauses move the fee again.
--
-- WHEN NOT TO USE IT
--   Solah part, with nothing to mend: until the first day from 1 January closes in WMT. That is 4pm Lagos on Friday
--   1 January if any member keeps Kuala Lumpur's time (their 11pm), otherwise 11pm Lagos.
--   Solah part, mending by hand (AFTER, 3): until the first notes for 1 January fall due, because from then a member who
--   hasn't done hers can't tick, and that day can't be given back. That is 2am Lagos on Saturday 2 January for a member
--   in Kuala Lumpur (9am there), otherwise 9am Lagos. From then on, don't use the Solah part without Muheez: switching
--   the rule off for new days (space_settings.prayers_compulsory = false) is the smaller step.
--   Coach and fee parts: any time. Nothing a member has done under them is read differently by the old functions.
--
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
\if :{?way}
\else
  \set way none
\endif
select :'way' in ('everything', 'solah') as way_ok \gset
\if :way_ok
\else
  do $$ begin raise exception 'UNDO-WEDNESDAY: say which way: -v way=everything or -v way=solah. Nothing was changed.'; end $$;
\endif

-- Where we start: which of the six are in. And nothing newer that leans on them.
select (pg_get_functiondef('public.my_share_cards(uuid)'::regprocedure) like '%''target'', case when private.prayers_apart_on%') as in_997560,
       to_regprocedure('private.prayers_apart_on(uuid, date)') is not null as in_997500,
       to_regprocedure('public.coach_report_save(uuid, uuid, uuid, text, text, text, text)') is not null as in_997000,
       to_regprocedure('private.same_date_period(public.subscriptions, timestamptz, integer)') is not null as in_996500,
       position(E'  if tg_op = ''INSERT'' and not (v_ending or v_away or v_moves) then return null; end if;\n'
                in pg_get_functiondef('private.pause_moves_fee()'::regprocedure)) > 0 as in_996000,
       position('''reason'', case when private.compulsory_left(r) then ''compulsory'''
                in pg_get_functiondef('public.missed_days_for_admin(uuid)'::regprocedure)) > 0
         or position('PRAYERS-APART: a day missed for a compulsory item (an own MUST or a prayer), one form'
                in pg_get_functiondef('public.missed_day_page(uuid, date, uuid)'::regprocedure)) > 0 as in_997590,
       position('coalesce((select s.prayers_apart_from from public.space_settings s where s.space_id = p_space and s.prayers_apart_from <= v_day)'
                in pg_get_functiondef('public.family_space(uuid)'::regprocedure)) > 0 as in_997620,
       coalesce((select pg_get_functiondef(p.oid) like '%SOLAH-PERFECT%' from pg_proc p where p.oid = to_regprocedure('private.prayers_apart_judge(uuid, uuid, date, boolean)')), false) as in_997597,
       to_regprocedure('private.admin_miss(public.day_results)') is not null as in_997632,
       to_regprocedure('public.leaderboard(uuid, text, text, date, integer)') is not null as in_997635,
       to_regclass('supabase_migrations.schema_migrations') is not null as has_list \gset
\if :has_list
  select exists (select 1 from supabase_migrations.schema_migrations where version = '20270222997900') as in_997900 \gset
\else
  \set in_997900 f
\endif
select 'UNDO-WEDNESDAY ' || :'way' || ' · ' || to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD HH24:MI') || ' Lagos · in now: '
       || concat_ws(', ', case when :'in_997560' then '997560' end, case when :'in_997500' then '997500/997550' end,
                    case when :'in_997000' then '997000' end, case when :'in_996500' then '996500' end, case when :'in_996000' then '996000' end);
\if :in_997900
  do $$ begin raise exception 'UNDO-WEDNESDAY: 20270222997900 (#989) is applied. Undo it first, by its own undo. Nothing was changed.'; end $$;
\endif
\if :in_997597
  do $$ begin raise exception 'UNDO-WEDNESDAY: 20270222997597 (SOLAH-PERFECT) is in. Undo it first, by its own undo (scripts/oneoff/2027-01-solah-perfect-undo.sql). Nothing was changed.'; end $$;
\endif
\if :in_997632
  do $$ begin raise exception 'UNDO-WEDNESDAY: 20270222997632 (ADMIN-DAY-WORDS) is in. Undo it first, by its own undo (scripts/oneoff/2027-01-admin-day-words-undo.sql). Nothing was changed.'; end $$;
\endif
\if :in_997635
  do $$ begin raise exception 'UNDO-WEDNESDAY: 20270222997635 (LEADERBOARD) is in. Undo it first, by its own undo (scripts/oneoff/2027-01-leaderboard-undo.sql). Nothing was changed.'; end $$;
\endif
\if :in_997590
  do $$ begin raise exception 'UNDO-WEDNESDAY: 20270222997590 (ADMIN-FORM) is in. Undo it first, by its own undo (scripts/oneoff/2027-01-admin-form-undo.sql). Nothing was changed.'; end $$;
\endif
\if :in_997620
  do $$ begin raise exception 'UNDO-WEDNESDAY: 20270222997620 (FAMILY-WEEK) is in. Undo it first, by its own undo (scripts/oneoff/2027-01-family-week-undo.sql). Nothing was changed.'; end $$;
\endif

-- STEP 0: the prayers' date, while no day from it has closed in WMT.
\set date_back f
\if :in_997500
  select coalesce((select s.prayers_apart_from is not null
                          and not exists (select 1 from public.day_results r where r.space_id = s.space_id and r.day >= s.prayers_apart_from)
                     from public.space_settings s join public.spaces p on p.id = s.space_id where p.slug = 'wmt'), false) as date_back \gset
\endif
\if :date_back
  \echo 'STEP 0: the prayers'' date comes off (prayers-apart-date-back.sql)'
  \ir ../../scripts/oneoff/prayers-apart-date-back.sql
\else
  \echo 'STEP 0: the prayers'' date: not set, or a day from it has closed already, so it goes with #987''s undo'
\endif

-- STEP 1: 997560 STORY-APART. Its file is one transaction when run with -1, so it's wrapped here.
\if :in_997560
  \echo 'STEP 1: 20270222997560 STORY-APART'
  begin;
  \ir ../../scripts/oneoff/2027-01-story-apart-undo.sql
  commit;
\else
  \echo 'STEP 1: 20270222997560 STORY-APART: not in, skipped'
\endif

-- STEP 2: 997550 then 997500, #987's own undo (its own transaction).
\if :in_997500
  \echo 'STEP 2: 20270222997550 and 20270222997500 PRAYERS-APART'
  \ir ../../scripts/oneoff/2027-01-prayers-apart-undo.sql
\else
  \echo 'STEP 2: 20270222997550 and 20270222997500 PRAYERS-APART: not in, skipped'
\endif

select :'way' = 'everything' as all_six \gset
\if :all_six
  -- STEP 3: 997000 COACH-REPORT (its own transaction; it refuses while #987 is in).
  \if :in_997000
    \echo 'STEP 3: 20270222997000 COACH-REPORT'
    \ir ../../scripts/oneoff/2026-12-30-coach-reports-undo.sql
  \else
    \echo 'STEP 3: 20270222997000 COACH-REPORT: not in, skipped'
  \endif
  -- STEP 4: 996500 SAME-DATE. Its file is one transaction when run with -1, so it's wrapped here.
  \if :in_996500
    \echo 'STEP 4: 20270222996500 SAME-DATE'
    begin;
    \ir ../../scripts/oneoff/2027-01-same-date-undo.sql
    commit;
  \else
    \echo 'STEP 4: 20270222996500 SAME-DATE: not in, skipped'
  \endif
  -- STEP 5: 996000 PAUSE-FEE (its own transaction).
  \if :in_996000
    \echo 'STEP 5: 20270222996000 PAUSE-FEE'
    \ir ../../scripts/oneoff/2026-12-pause-fee-undo.sql
  \else
    \echo 'STEP 5: 20270222996000 PAUSE-FEE: not in, skipped'
  \endif
\else
  \echo 'STEPS 3 to 5: kept (way=solah): COACH-REPORT, SAME-DATE and PAUSE-FEE stay in'
\endif
\echo 'UNDO-WEDNESDAY: done. Next: undo-wednesday-count.sql (AFTER IT in docs/runbooks/undo-wednesday.sql).'

-- AFTER IT (by hand, reading each answer before the next; counts only on the board)
-- 1. The app as it was (BEFORE, 1) opens Today, ticks, and closes a day for a made-up account on staging.
-- 2. Members whose rules are '2027-01' only and who haven't finished Welcome: they'll be asked to press "I commit" again.
--    (undo-wednesday-count.sql prints this and the count in 3.)
--      select count(*) from public.covenant_acceptances a join public.onboarding o on o.space_id = a.space_id and o.user_id = a.user_id
--       where a.version = '2027-01' and o.completed_at is null
--         and not exists (select 1 from public.covenant_acceptances b where b.space_id = a.space_id and b.user_id = a.user_id and b.version <> '2027-01');
-- 3. Solah part after a day from 1 January has closed: the days that closed missed under the rule, closed again by the old
--    one, oldest first, with Muheez, as the service role. A day the old rule also misses stays as it was; a day it meets
--    becomes met and what it asked goes. Count first:
--      select r.day, count(*) from public.day_results r join public.spaces s on s.id = r.space_id
--       where s.slug = 'wmt' and r.day >= date '2027-01-01' and r.status = 'missed' group by 1 order by 1;
--    then (undo-wednesday-recount.sql does this in one transaction, refuses while the rule is in, and prints how many
--    days went from missed to what and how many notes and pledges it cancelled):
--      do $$ declare r record; begin
--        for r in select x.space_id, x.user_id, x.day from public.day_results x join public.spaces s on s.id = x.space_id
--                  where s.slug = 'wmt' and x.day >= date '2027-01-01' and x.status = 'missed' order by x.day loop
--          perform private.close_member_day(r.space_id, r.user_id, r.day);
--        end loop;
--      end $$;
-- 4. Tell members what changed back, in the group's own words, if they were told the rule was coming (BEFORE, 3).
