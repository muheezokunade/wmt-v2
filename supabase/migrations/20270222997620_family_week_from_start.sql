-- FAMILY-WEEK (Reviewer, #830 29 Dec 18:10, item 5): the Family page's "N% this week" never reaches back before the day the
-- prayers stood apart (space_settings.prayers_apart_from). Those days were scored by the old rule (the prayers in the 80%),
-- so on Friday 1 January the line showed December's 100% under "0 of 3 have reached 80%". Now, on 1 January there is no
-- line (no counted day yet this week), from Saturday it is 1 January's days, and from Monday 4 January it is as before.
-- A space without the date, and every day before it, is unchanged. family_space is changed in place: the one line, checked to be there once.
-- Undo: scripts/oneoff/2027-01-family-week-undo.sql. Its undo comes BEFORE #1026's way back (undo-wednesday.sql, solah or
-- everything): that drops space_settings.prayers_apart_from, which family_space then reads (Reviewer, #830 29 Dec 19:46).
do $$
declare
  v_old text := pg_get_functiondef('public.family_space(uuid)'::regprocedure);
  v_from constant text := 'r.day >= v_day - (extract(isodow from v_day)::int - 1) and r.day < v_day';
  v_to constant text := 'r.day >= greatest(v_day - (extract(isodow from v_day)::int - 1), coalesce((select s.prayers_apart_from from public.space_settings s where s.space_id = p_space and s.prayers_apart_from <= v_day), ''-infinity''::date)) and r.day < v_day';
begin
  if (length(v_old) - length(replace(v_old, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'FAMILY-WEEK: family_space has changed (found % times); update this migration',
      (length(v_old) - length(replace(v_old, v_from, ''))) / length(v_from);
  end if;
  execute replace(v_old, v_from, v_to);
end $$;
