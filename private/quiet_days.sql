-- private.quiet_days(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261223090000_family_thread.sql

CREATE OR REPLACE FUNCTION private.quiet_days(p_space uuid, p_user uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when exists (select 1 from public.leave_days l where l.space_id = p_space and l.user_id = p_user and l.status = 'booked'
                   and l.day between private.member_date(p_space, p_user) - 1 and private.member_date(p_space, p_user))
      or exists (select 1 from public.pauses pz where pz.space_id = p_space and pz.user_id = p_user and pz.cancelled_at is null
                   and private.member_date(p_space, p_user) - 1 <= pz.end_day and pz.start_day <= private.member_date(p_space, p_user))
      or exists (select 1 from public.free_days f where f.space_id = p_space
                   and f.day between private.member_date(p_space, p_user) - 1 and private.member_date(p_space, p_user))
    then 0
    else floor(extract(epoch from private.rules_now() - coalesce(
           (select max(td.ticked_at) from public.task_days td where td.space_id = p_space and td.owner_id = p_user),
           (select m.created_at from public.memberships m where m.space_id = p_space and m.user_id = p_user))) / 86400)::int
  end
$function$;
