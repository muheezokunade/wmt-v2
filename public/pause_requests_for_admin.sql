-- public.pause_requests_for_admin(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221900000_pause_requests.sql
--   20270221960000_pause_followups.sql
--   20270222800000_owner_only.sql
--   20270222897000_pause_prayers.sql
--   20270222899000_end_pause.sql

CREATE OR REPLACE FUNCTION public.pause_requests_for_admin(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_admin(p_space);
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', r.id, 'status', r.status, 'start_day', r.start_day, 'end_day', r.end_day,
             'effective_from', r.effective_from, 'all_actions', r.all_actions,
             'prayers_too', r.all_actions or private.pause_covers_all(r.space_id, r.user_id, r.series_ids, r.start_day, r.end_day),  -- PAUSE-PRAYERS
             'reason', r.reason, 'note', r.note,
             'photo_file_id', case when private.sees_request_photo(p_space) then r.photo_file_id end, /* OWNER-ONLY */ 'created_at', r.created_at, 'decided_at', r.decided_at,
             'by_admin', r.created_by is distinct from r.user_id,
             'member', jsonb_build_object('id', r.user_id, 'first_name', pr.first_name, 'time_zone', pr.time_zone, 'gender', pr.gender),
             -- END-PAUSE: the member's today while it can still be ended (running, booked, or "a mistake" on its last day).
             'ending', case when r.status = 'approved' and r.ended_early_on is null
                                 and (r.end_day > private.member_date(r.space_id, r.user_id)
                                      or (r.end_day = private.member_date(r.space_id, r.user_id) and r.pause_id is not null
                                          and (coalesce(r.effective_from, r.start_day) < r.end_day
                                               or (coalesce(r.decided_at, r.created_at) at time zone private.member_time_zone(r.space_id, r.user_id))::date = r.end_day)))
                            then jsonb_build_object('today', private.member_date(r.space_id, r.user_id)) end,
             'ended_early_on', r.ended_early_on, 'end_counted', r.end_counted,
             'family', (select bf.name from public.buddy_family_members fm
                          join public.buddy_families bf on bf.id = fm.family_id
                         where fm.space_id = r.space_id and fm.user_id = r.user_id and fm.left_on is null
                         order by fm.joined_on desc limit 1),
             'actions', (select coalesce(jsonb_agg(t.title order by t.title), '[]'::jsonb)
                           from public.tasks t where t.id = any (r.task_ids)),
             'overdue', case when r.status = 'waiting' then (
               select coalesce(jsonb_agg(k.kind order by k.kind desc), '[]'::jsonb) from (
                 select distinct case when exists (select 1 from public.subscriptions s where s.id = o.id)
                                      then 'fee' else 'missed_day' end as kind
                   from private.overdue_items(r.space_id, r.user_id, private.rules_now()) o) k) else '[]'::jsonb end,
             'history', jsonb_build_object(
               'pauses', (select coalesce(jsonb_agg(jsonb_build_object('start_day', p.start_day, 'end_day', p.end_day)
                                                    order by p.start_day desc), '[]'::jsonb)
                            from public.pauses p
                           where p.space_id = r.space_id and p.user_id = r.user_id and p.cancelled_at is null
                             and p.end_day >= current_date - 90 and p.id is distinct from r.pause_id),
               'partial_pauses', (select count(*) from public.pause_requests o
                                   where o.space_id = r.space_id and o.user_id = r.user_id and o.id <> r.id
                                     and o.status = 'approved' and not o.all_actions and o.end_day >= current_date - 90),
               'leave_days', (select count(*) from public.leave_days l
                               where l.space_id = r.space_id and l.user_id = r.user_id and l.status = 'booked'
                                 and l.day >= current_date - 90),
               'pardons', (select count(*) from public.pardon_requests pq
                            where pq.space_id = r.space_id and pq.member_id = r.user_id and pq.status = 'granted'
                              and pq.day >= current_date - 90),
               'missed_days', (select count(*) from public.day_results d
                                where d.space_id = r.space_id and d.user_id = r.user_id and d.status = 'missed'
                                  and d.day >= current_date - 90)))
             order by (r.status = 'waiting') desc, r.start_day, r.created_at), '[]'::jsonb)
      from public.pause_requests r
      join public.profiles pr on pr.id = r.user_id
     where r.space_id = p_space
       and (r.status = 'waiting' or coalesce(r.decided_at, r.created_at) > now() - interval '30 days')
  );
end;
$function$;
