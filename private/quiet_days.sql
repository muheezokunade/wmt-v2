-- private.quiet_days(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261223090000_family_thread.sql
--   20270222370000_quiet_from_day_one.sql
--   20270222890000_first_day.sql

CREATE OR REPLACE FUNCTION private.quiet_days(p_space uuid, p_user uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when not private.counts_on(p_space, p_user, private.member_date(p_space, p_user))
      or exists (select 1 from public.leave_days l where l.space_id = p_space and l.user_id = p_user and l.status = 'booked'
                   and l.day between private.member_date(p_space, p_user) - 1 and private.member_date(p_space, p_user))
      or exists (select 1 from public.pauses pz where pz.space_id = p_space and pz.user_id = p_user and pz.cancelled_at is null
                   and private.member_date(p_space, p_user) - 1 <= pz.end_day and pz.start_day <= private.member_date(p_space, p_user))
      or exists (select 1 from public.free_days f where f.space_id = p_space
                   and f.day between private.member_date(p_space, p_user) - 1 and private.member_date(p_space, p_user))
    then 0
    else floor(extract(epoch from private.rules_now() - greatest(
           coalesce((select max(td.ticked_at) from public.task_days td where td.space_id = p_space and td.owner_id = p_user),
                    (select m.created_at from public.memberships m where m.space_id = p_space and m.user_id = p_user)),
           (select greatest(r.first_day, r.counts_from)::timestamp at time zone private.member_time_zone(p_space, p_user)
              from private.rules_first r where r.space_id = p_space and r.user_id = p_user))) / 86400)::int
  end
$function$;
