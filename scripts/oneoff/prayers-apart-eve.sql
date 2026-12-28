-- PRAYERS-APART (Reviewer, #830 27 Dec 17:32 and 18:13): the notice on the evening before the prayers stand on their own.
-- The Reviewer runs it on production on Thursday 31 December at about 19:00 Lagos, after prayers-apart-date.sql has set
-- the date (on Wednesday 30 December at about 23:45). The morning one, on 1 January, comes from the database's own sweep.
--
-- * Everyone active in the WMT group gets it once, in the bell and on their phone: the same words for everyone, so it
--   gives nothing away about anyone (excused days included).
-- * Left out: anyone whose whole-membership pause still covers 1 January (they're told when they come back, by Today).
--   Someone whose pause ends on 31 December gets it. A cancelled pause doesn't count.
-- * Urgent, so the daily limit of 3 ordinary notices can't hold it back on the one evening it matters. Quiet hours don't
--   come into it at 19:00 either way.
-- * Once however often it's run: each member's notice has the same key, and a second run adds nothing.
-- * It refuses if the update isn't there, if WMT's prayers_apart_from isn't 1 January 2027, or on any day but 31 December
--   in Lagos, so nobody is told of a rule that isn't set.
-- * It writes counts only, never a name. One statement: all of it happens, or none of it.
-- Test: scripts/oneoff/prayers-apart-eve.test.sh (race tests job).
\set ON_ERROR_STOP on
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_day date := (private.rules_now() at time zone 'Africa/Lagos')::date;
  v_from date;
  v_before integer;
  v_after integer;
  v_members integer;
  v_paused integer;
begin
  if v_space is null then raise exception 'PRAYERS-APART-EVE: the WMT Space was not found'; end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'space_settings' and column_name = 'prayers_apart_from') then
    raise exception 'PRAYERS-APART-EVE: the PRAYERS-APART update (20270222997500) is not on this database';
  end if;
  execute 'select prayers_apart_from from public.space_settings where space_id = $1' into v_from using v_space;
  if v_from is distinct from date '2027-01-01' then
    raise exception 'PRAYERS-APART-EVE: WMT''s prayers_apart_from is %, not 2027-01-01: run prayers-apart-date.sql first', coalesce(v_from::text, 'not set');
  end if;
  if v_day <> date '2026-12-31' then
    raise exception 'PRAYERS-APART-EVE: it is % in Lagos; this notice is for the evening of 31 December only', v_day;
  end if;
  create temp table pa_eve_to on commit drop as
    select m.user_id,
           exists (select 1 from public.pauses p
                    where p.space_id = v_space and p.user_id = m.user_id and p.cancelled_at is null
                      and date '2027-01-01' between p.start_day and p.end_day) as paused
      from public.memberships m
     where m.space_id = v_space and m.status = 'active';
  select count(*), count(*) filter (where paused) into v_members, v_paused from pa_eve_to;
  select count(*) into v_before from public.notifications n where n.space_id = v_space and n.dedupe_key = 'prayers-apart-eve:2026-12-31';
  perform private.queue_notification(v_space, t.user_id, 'system', 'From tomorrow, your five prayers stand on their own',
            'Tick all five each day: a prayer left unticked makes the day missed. Your 80% now comes from your own actions only.',
            '/today', 'prayers-apart-eve:2026-12-31', true)
     from pa_eve_to t
    where not t.paused;
  select count(*) into v_after from public.notifications n where n.space_id = v_space and n.dedupe_key = 'prayers-apart-eve:2026-12-31';
  raise notice 'PRAYERS-APART-EVE: % active members, % left out (paused over 1 January), % to be told; % notices before this run, % now (% new)',
    v_members, v_paused, v_members - v_paused, v_before, v_after, v_after - v_before;
  drop table pa_eve_to;
end $$;
