-- PRAYERS-APART (Reviewer, #830 27 Dec 18:19): switch the rule on for WMT from Friday 1 January 2027.
-- The update (20270222997500) goes live asleep on Thursday 31 December at about 00:30 with no date. The Reviewer runs this on production
-- on Thursday 31 December at about 01:05 Lagos, once the release is checked (Reviewer, c707), well before Claude 4's evening
-- notice (prayers-apart-eve.sql, Thursday about 19:00).
--
-- * WMT only, 2027-01-01 only. It refuses if the update isn't there, if the date is already set (to anything), or if any
--   day from 1 January has closed in WMT (the update's own trigger refuses that too).
-- * It prints what was set before and after, and how many members' days have closed on the latest closed day: counts and
--   dates only, never a name. One statement: all of it happens, or none of it.
-- * The way back is prayers-apart-date-back.sql: it clears the date, and works only until the first day of 1 January closes
--   (for WMT, Kuala Lumpur's members at 15:00 UTC on 1 January, if any are there; otherwise Lagos at 22:00 UTC).
-- Test: scripts/oneoff/prayers-apart-date.test.sh (race tests job).
\set ON_ERROR_STOP on
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_before date;
  v_after date;
  v_latest date;
  v_on_latest integer;
begin
  if v_space is null then raise exception 'PRAYERS-APART-DATE: the WMT Space was not found'; end if;
  if to_regproc('private.prayers_apart_judge') is null then
    raise exception 'PRAYERS-APART-DATE: the PRAYERS-APART update (20270222997500) is not on this database';
  end if;
  execute 'select prayers_apart_from from public.space_settings where space_id = $1' into v_before using v_space;
  select max(day) into v_latest from public.day_results where space_id = v_space;
  select count(*) into v_on_latest from public.day_results where space_id = v_space and day = v_latest;
  raise notice 'PRAYERS-APART-DATE: before: prayers_apart_from = %; latest closed day in WMT: % (% members)',
    coalesce(v_before::text, 'not set'), coalesce(v_latest::text, 'none'), v_on_latest;
  if v_before is not null then
    raise exception 'PRAYERS-APART-DATE: the date is already set (%); nothing changed', v_before;
  end if;
  if v_latest >= date '2027-01-01' then
    raise exception 'PRAYERS-APART-DATE: a day from 1 January has already closed in WMT (%); too late to set it', v_latest;
  end if;
  execute 'update public.space_settings set prayers_apart_from = date ''2027-01-01'' where space_id = $1' using v_space;
  execute 'select prayers_apart_from from public.space_settings where space_id = $1' into v_after using v_space;
  if v_after is distinct from date '2027-01-01' then raise exception 'PRAYERS-APART-DATE: the date did not set'; end if;
  raise notice 'PRAYERS-APART-DATE: after: prayers_apart_from = %', v_after;
end $$;
