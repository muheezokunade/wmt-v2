-- DAY-ONE (#27, Claude 9's walk, 23 Dec): someone who signed up, put the welcome off and accepted the rules five days
-- later showed as "Quiet for 5 days" to the family they had just joined, with a nudge to send, before their first day.
-- Being quiet is now counted from Day 1 (RULES-FIRST), and nobody is quiet while their days wait. Everyone else, and
-- everyone who has ticked since Day 1, is as before.
create or replace function private.quiet_days(p_space uuid, p_user uuid)
returns integer
language sql
stable security definer
set search_path = ''
as $$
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
           (select r.first_day::timestamp at time zone private.member_time_zone(p_space, p_user)
              from private.rules_first r where r.space_id = p_space and r.user_id = p_user))) / 86400)::int
  end
$$;
