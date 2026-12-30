-- public.family_space(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261223090000_family_thread.sql
--   20270221125000_a02_family_space.sql
--   20270221880000_family_pct.sql
--   20270221900000_pause_requests.sql
--   20270222170000_family_must_left.sql
--   20270222997500_prayers_apart.sql
--   20270222997560_story_apart.sql

CREATE OR REPLACE FUNCTION public.family_space(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_family uuid;
  v_day date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  v_family := private.current_family(v_user, p_space);
  if v_family is null then return null; end if;
  v_day := private.member_date(p_space, v_user);
  return (
    select jsonb_build_object(
      'id', f.id, 'name', f.name, 'target', 80,
      -- This week (Monday to yesterday), the family's average of the days it may see.
      'week_pct', (select floor(avg(r.pct))::int from public.day_results r
                    join public.buddy_family_members fm on fm.user_id = r.user_id and fm.family_id = f.id
                   where r.space_id = p_space and r.day >= v_day - (extract(isodow from v_day)::int - 1) and r.day < v_day
                     and r.status in ('perfect', 'met', 'missed')
                     and not private.compulsory_left(r)   -- PRAYERS-APART
                     and (fm.left_on is null or fm.left_on > v_day)
                     and (r.user_id = v_user or private.family_sees_day(r.user_id, p_space))),
      'members', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'user_id', fm.user_id, 'first_name', p.first_name, 'me', fm.user_id = v_user,
                 'buddy', coalesce(private.current_buddy(p_space, v_user) = fm.user_id, false),
                 'must_left', case when fm.user_id <> v_user and private.family_sees_day(fm.user_id, p_space) then private.family_must_left(p_space, fm.user_id) end,
                      'pct', case when fm.user_id = v_user or private.family_sees_day(fm.user_id, p_space) then (
                          select case when count(*) = 0 then null
                                      else floor(count(*) filter (where d.done) * 100.0 / count(*))::int end
                            from private.tasks_on(p_space, fm.user_id, private.member_date(p_space, fm.user_id)) t
                            left join public.task_days d on d.task_id = t.id and d.day = private.member_date(p_space, fm.user_id)
                           where t.builtin is null or not private.prayers_apart_on(p_space, private.member_date(p_space, fm.user_id))) end,   -- PRAYERS-APART
                 'paused', exists (select 1 from public.pauses pz
                                where pz.space_id = p_space and pz.user_id = fm.user_id and pz.cancelled_at is null
                                  and private.member_date(p_space, fm.user_id) between pz.start_day and pz.end_day),
                 'quiet_days', case when fm.user_id <> v_user and private.family_sees_day(fm.user_id, p_space)
                                    then private.quiet_days(p_space, fm.user_id) end)
                 order by fm.user_id <> v_user, p.first_name)
          from public.buddy_family_members fm
          join public.profiles p on p.id = fm.user_id
         where fm.family_id = f.id and fm.joined_on <= v_day and (fm.left_on is null or fm.left_on > v_day)), '[]'::jsonb)
    )
    from public.buddy_families f where f.id = v_family
  );
end;
$function$;
