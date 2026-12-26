-- public.admin_members(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261219090000_admin_members.sql
--   20270222790000_admin_waiting.sql
--   20270222800000_owner_only.sql
--   20270222890000_first_day.sql
--   20270222891000_free_days_from_first_day.sql

CREATE OR REPLACE FUNCTION public.admin_members(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_now timestamptz := private.rules_now();
  v_owner boolean := private.is_owner(p_space);
begin
  perform private.require_admin(p_space);
  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb - 'sort_key' order by x.sort_key, x.first_name nulls last)
      from (
        select m.user_id, p.first_name, p.gender, case when v_owner then u.email end as email, m.role, /* OWNER-ONLY */ m.status as membership_status,
               m.created_at as joined_at, p.time_zone,
               f.id as family_id, f.name as family_name,
               b.id as buddy_id, b.first_name as buddy_name,
               r.avg7, r.missed7, blk.blocked, q.quiet_days,
               coalesce(st.xp, 0) as xp, coalesce(st.coins, 0) as coins, coalesce(st.streak, 0) as streak,
               case when m.status = 'active' then private.leave_left(p_space, m.user_id, date_trunc('month', d.today)::date) end as leave_left,
               sub.status as subscription_status, case when v_owner then sub.trial_ends_at end as trial_ends_at, case when v_owner then sub.free_from end as free_from,
               case when v_owner then sub.current_period_end end as current_period_end,
               case when v_owner then sub.grace_ends_at end as grace_ends_at,
               exists (select 1 from public.pardon_reviewers pr where pr.space_id = p_space and pr.user_id = m.user_id and pr.active) as pardon_reviewer,
               private.on_full_pause(p_space, m.user_id) as paused,
               private.set_up(p_space, m.user_id) as set_up,   -- NEWCOMERS
               case when m.status <> 'active' then 'inactive'
                    when blk.blocked then 'blocked'
                    when r.missed7 >= 3 then 'at_risk'
                    when q.quiet_days >= 3 then 'quiet'
                    else 'on_track' end as status,
               case when m.status <> 'active' then 5 when blk.blocked then 1 when r.missed7 >= 3 then 0
                    when q.quiet_days >= 3 then 2 else 3 end as sort_key
          from public.memberships m
          join public.profiles p on p.id = m.user_id
          left join auth.users u on u.id = m.user_id
          cross join lateral (select private.member_date(p_space, m.user_id) as today) d
          left join public.buddy_families f on f.id = private.current_family(m.user_id, p_space)
          left join public.profiles b on b.id = private.current_buddy(p_space, m.user_id)
          left join public.member_stats st on st.space_id = p_space and st.user_id = m.user_id
          cross join lateral (
            select floor(avg(dr.pct) filter (where dr.status in ('perfect', 'met', 'missed')))::int as avg7,
                   count(*) filter (where dr.status = 'missed')::int as missed7
              from public.day_results dr
             where dr.space_id = p_space and dr.user_id = m.user_id and dr.day >= d.today - 7 and dr.day < d.today) r
          cross join lateral (
            select exists (select 1 from private.overdue_items(p_space, m.user_id, v_now))
                   or exists (select 1 from public.subscriptions s where s.space_id = p_space and s.user_id = m.user_id
                                and s.status = 'blocked' and s.ended_at is null) as blocked) blk
          cross join lateral (
            select floor(extract(epoch from v_now - coalesce(
                     (select max(td.ticked_at) from public.task_days td where td.space_id = p_space and td.owner_id = m.user_id),
                     m.created_at)) / 86400)::int as quiet_days) q
          left join lateral (
            select s.status, s.trial_ends_at, s.free_from, s.current_period_end, s.grace_ends_at
              from public.subscriptions s
             where s.space_id = p_space and s.user_id = m.user_id
             order by (s.ended_at is null) desc, s.created_at desc limit 1) sub on true
         where m.space_id = p_space
      ) x), '[]'::jsonb);
end;
$function$;
