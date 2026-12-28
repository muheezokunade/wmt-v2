-- OWN-PRAYERS (Reviewer, #830 28 Dec 15:57): actions of a member's own that only repeat one of the five daily prayers,
-- running on or after a day (1 January by default). From Friday WMT asks for the five prayers itself, so such an action
-- asks for the same prayer twice, and counts twice in their own 80%. Read-only: functions in pg_temp only.
--
-- pg_temp.only_a_prayer(title) is the coach's own rule, builtIn() in workers/coach/src/check.ts (#1014, d39c57f7), the
-- same pattern word for word: a name with anything more in it (the masjid, on time, early, witr, waking up, a word we
-- aren't sure of) is the member's own habit and isn't one. If the coach's rule changes, change this with it.
-- Its test, with the coach test's own names both ways: own-prayers.test.sql beside this file.
--
-- Nothing here can show that a member is on excused days: it never reads excused periods, the actions' excused mark,
-- set-aside days, ticks or day results, and it returns no dates or status.

-- The coach's text clean-up (plain + low, and check()'s one trailing full stop), then its marks taken off.
create or replace function pg_temp.prayer_name_text(p_title text) returns text language sql immutable as $f$
  select lower(regexp_replace(normalize(
           btrim(regexp_replace(btrim(regexp_replace(translate(coalesce(p_title, ''), E'\u2018\u2019`', $q$'''$q$),
                                               E'[\\s\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+', ' ', 'g')),
                          '\.$', '')),
           NFD), E'[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]', '', 'g')) $f$;

-- BUILT_IN from check.ts, built from the same three pieces.
create or replace function pg_temp.prayer_pattern() returns text language sql immutable as $f$
  with p as (
    select $r$(?:fajr|subhi?|asuba|zuhri?|dhuhr|zuhur|azahar|asri?|la'?asar|maghrib|magh?riba?|magariba|isha'?[ai]?|jumu'?ah|jumm?ah)$r$ as prayer,
           $r$(?:every ?day|each day|daily|lojoojumo|kullum|a day|today|every (?:morning|night|evening)|in the (?:morning|evening|afternoon)|at night|at (?:home|work|school|lunch|noon)|(?:at|on|in|during) (?:(?:my|your|the|a) )?(?:lunch )?break(?: time)?|(?:when|after|as soon as) (?:i|you) wake(?: up)?|after waking(?: up)?|before (?:work|bed|sleep|sleeping|school))$r$ as plain_when
  ), f as (
    select p.*, $r$(?:(?:a|any|all|of|my|your|the|each|every|five|5|daily|obligatory|fard) )*(?:$r$ || p.prayer || $r$(?:(?:,| and|, and| &) (?:the )?$r$ || p.prayer
             || $r$)*(?: (?:prayers?|sala[ht]s?))?|sallar (?:asuba|azahar|la'?asar|magariba|isha'?i?)|prayers?|sala[ht]s?|(?:five|5) times)$r$ as five
      from p
  )
  select $r$^(?:(?:pray|ki ?run|ki irun|yi salla[rh]?|yi|perform|observe|offer|say|do|keep|keep up|complete|tick|don't miss|do not miss|never miss) )?$r$
         || f.five || $r$(?:,? $r$ || f.plain_when || $r$)*$$r$
    from f $f$;

create or replace function pg_temp.only_a_prayer(p_title text) returns boolean language sql immutable as $f$
  select pg_temp.prayer_name_text(p_title) ~ pg_temp.prayer_pattern() $f$;

-- One row per action of their own (one series, however often it was edited) that is only a prayer and counts on at least
-- one day from p_from: an active member of an active Space, the action's goal in that month and not dropped by then, the
-- version in force that day, and a day its schedule falls on. Same reading as private.tasks_on, minus anything about the
-- member's own days. A goal carried on keeps effective_to empty, so the month is what ends a December action.
-- One-off actions have no goal and never count in the day, so they're not here.
create or replace function pg_temp.own_prayers(p_from date)
returns table (space_id uuid, user_id uuid, series_id uuid, title text, must boolean)
language sql stable as $f$
  with running as (
    select t.space_id, t.owner_id, t.series_id, t.title, t.must, t.effective_from
      from public.tasks t
      join public.goals g on g.id = t.goal_id and g.space_id = t.space_id
      join public.memberships m on m.space_id = t.space_id and m.user_id = t.owner_id and m.status = 'active'
      join public.spaces s on s.id = t.space_id and s.status = 'active'
     where t.builtin is null and not t.one_off
       and g.month >= date_trunc('month', p_from)::date
       and exists (
         select 1
           from generate_series(greatest(t.effective_from, g.month, p_from),
                                least(coalesce(t.effective_to, 'infinity'::date), (g.month + interval '1 month - 1 day')::date,
                                      coalesce(g.dropped_from - 1, 'infinity'::date)),
                                interval '1 day') d
          where case t.schedule
                  when 'daily' then true
                  when 'weekdays' then extract(isodow from d) between 1 and 5
                  else extract(dow from d)::smallint = any (t.days)
                end)
       and pg_temp.only_a_prayer(t.title)
  )
  select distinct on (r.space_id, r.owner_id, r.series_id) r.space_id, r.owner_id, r.series_id, r.title,
         bool_or(r.must) over (partition by r.space_id, r.owner_id, r.series_id)
    from running r
   order by r.space_id, r.owner_id, r.series_id, r.effective_from desc $f$;

-- What the public file prints: three counts, and nothing else.
create or replace function pg_temp.own_prayers_counts(p_from date) returns setof text language sql stable as $f$
  with f as (select * from pg_temp.own_prayers(p_from))
  select x from (
    select 1 as n, 'members: ' || count(distinct (f.space_id, f.user_id)) as x from f
    union all select 2, 'actions: ' || count(*) from f
    union all select 3, 'of them a MUST: ' || count(*) filter (where f.must) from f) c
   order by n $f$;
