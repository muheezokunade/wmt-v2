-- private.untangle_excused_periods()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221930000_excused_overlap.sql

CREATE OR REPLACE FUNCTION private.untangle_excused_periods()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_pair record;
  v_count integer := 0;
begin
  loop
    select a.id as first_id, b.id as second_id, b.starts_on as second_start,
           coalesce(a.ended_early_on, a.ends_on) as first_end, coalesce(b.ended_early_on, b.ends_on) as second_end
      into v_pair
      from public.excused_periods a
      join public.excused_periods b on b.user_id = a.user_id and b.id <> a.id
       and (a.starts_on, a.created_at, a.id) < (b.starts_on, b.created_at, b.id)
       and daterange(a.starts_on, coalesce(a.ended_early_on, a.ends_on)) && daterange(b.starts_on, coalesce(b.ended_early_on, b.ends_on))
     order by a.user_id, a.starts_on, a.created_at, a.id, b.starts_on, b.created_at, b.id
     limit 1;
    exit when not found;
    if v_pair.second_end <= v_pair.first_end then
      update public.excused_periods set ended_early_on = starts_on where id = v_pair.second_id;
    else
      update public.excused_periods set ended_early_on = v_pair.second_start where id = v_pair.first_id;
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;
