-- private.buddy_card(p_space uuid, p_user uuid, p_family_has_day boolean)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222920000_solo.sql
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION private.buddy_card(p_space uuid, p_user uuid, p_family_has_day boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
-- PL/pgSQL, not SQL: its plans are kept between calls on a connection, and the buddy's day is worked out only when it's needed
-- (the rehearsal of 25 December: an SQL function here was planned again on every Today, about 4 ms).
declare
  v_buddy uuid := private.current_buddy(p_space, p_user);
  v_theirs uuid;
  v_same boolean;
  v_day date;
  v_pct int;
  v_must int;
begin
  if v_buddy is null then return null; end if;
  v_theirs := private.current_family(v_buddy, p_space);
  v_same := coalesce(v_theirs is not null and v_theirs = private.current_family(p_user, p_space), false);
  if not (v_same and p_family_has_day)
     and exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = v_buddy and m.status = 'active') then
    v_day := private.member_date(p_space, v_buddy);
    select case when count(*) = 0 then null else floor(count(*) filter (where d.done) * 100.0 / count(*))::int end
      into v_pct
      from private.tasks_on(p_space, v_buddy, v_day) t
      left join public.task_days d on d.task_id = t.id and d.day = v_day
     where t.builtin is null or not private.prayers_apart_on(p_space, v_day);   -- PRAYERS-APART
    v_must := private.family_must_left(p_space, v_buddy);
  end if;
  return (select jsonb_build_object(
            'user_id', v_buddy, 'first_name', p.first_name,
            'same_family', v_same, 'family_name', case when v_same then (select f.name from public.buddy_families f where f.id = v_theirs) end,
            'day_in_family', v_same and p_family_has_day,
            'pct', v_pct, 'must_left', v_must)
            from public.profiles p where p.id = v_buddy);
end;
$function$;
