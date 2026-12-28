-- PRAYERS-APART: the way back from prayers-apart-date.sql. Clears WMT's prayers_apart_from, so the rule doesn't start.
-- Works only until the first day from 1 January closes in WMT: after that the update's trigger refuses
-- (prayers_apart_started), because that day was already judged by the new rule. To stop the rule after that, the update's
-- own undo (2027-01-prayers-apart-undo.sql) or prayers_compulsory = false is the way, with Muheez.
-- Prints before and after, counts and dates only. If the evening notice went out, members were told of a rule that now
-- won't start: tell them in the group's own words.
\set ON_ERROR_STOP on
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_before date;
  v_after date;
begin
  if v_space is null then raise exception 'PRAYERS-APART-DATE-BACK: the WMT Space was not found'; end if;
  if to_regproc('private.prayers_apart_judge') is null then
    raise exception 'PRAYERS-APART-DATE-BACK: the PRAYERS-APART update (20270222997500) is not on this database';
  end if;
  execute 'select prayers_apart_from from public.space_settings where space_id = $1' into v_before using v_space;
  raise notice 'PRAYERS-APART-DATE-BACK: before: prayers_apart_from = %', coalesce(v_before::text, 'not set');
  if v_before is null then raise exception 'PRAYERS-APART-DATE-BACK: the date is not set; nothing to clear'; end if;
  execute 'update public.space_settings set prayers_apart_from = null where space_id = $1' using v_space;
  execute 'select prayers_apart_from from public.space_settings where space_id = $1' into v_after using v_space;
  raise notice 'PRAYERS-APART-DATE-BACK: after: prayers_apart_from = %', coalesce(v_after::text, 'not set');
end $$;
