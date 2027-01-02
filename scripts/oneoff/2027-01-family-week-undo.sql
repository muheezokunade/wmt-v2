-- Undo FAMILY-WEEK (20270222997620): the Family page's week goes back to Monday to yesterday, whatever the date. No row is
-- touched. Run as one transaction, and BEFORE #1026's way back (undo-wednesday.sql): that drops
-- space_settings.prayers_apart_from, which this update makes family_space read.
begin;
do $$
declare
  v_old text := pg_get_functiondef('public.family_space(uuid)'::regprocedure);
  v_from constant text := 'r.day >= greatest(v_day - (extract(isodow from v_day)::int - 1), coalesce((select s.prayers_apart_from from public.space_settings s where s.space_id = p_space and s.prayers_apart_from <= v_day), ''-infinity''::date)) and r.day < v_day';
  v_to constant text := 'r.day >= v_day - (extract(isodow from v_day)::int - 1) and r.day < v_day';
begin
  if position(v_from in v_old) = 0 then raise exception 'FAMILY-WEEK undo: family_space has changed (found 0 times); update this file'; end if;
  execute replace(v_old, v_from, v_to);
end $$;
commit;
