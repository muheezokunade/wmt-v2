-- private.last_call_words(p_left text[], p_short boolean, p_need integer, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION private.last_call_words(p_left text[], p_short boolean, p_need integer, p_day date)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when cardinality(p_left) = 0 then format('%s more and today counts.', p_need)
    else format('%s still unticked%s',
           case cardinality(p_left)
             when 1 then private.prayer_name(p_left[1], p_day)
             else array_to_string((select array_agg(private.prayer_name(x, p_day) order by o)
                                     from unnest(p_left[1:cardinality(p_left) - 1]) with ordinality u(x, o)), ', ')
                  || ' and ' || private.prayer_name(p_left[cardinality(p_left)], p_day) end,
           case when p_short then format(', and %s more of your own.', p_need) else '.' end)
  end
$function$;
