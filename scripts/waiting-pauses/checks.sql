-- WAITING-PAUSES (Reviewer, #830 28 Dec 15:57): every pause request still waiting for an admin's answer. One approved after
-- midnight on Thursday is made under the new fee rule (PAUSE-FEE), so none should be left by then. Read-only: functions in
-- pg_temp only. Never reads or returns the member's reason or photo. Its test: waiting-pauses.test.sql beside this file.
create or replace function pg_temp.waiting_pauses()
returns table (request_id uuid, space_id uuid, user_id uuid, start_day date, end_day date, all_actions boolean,
               actions int, sent_at timestamptz, still_member boolean)
language sql stable as $f$
  select r.id, r.space_id, r.user_id, r.start_day, r.end_day, r.all_actions,
         case when r.all_actions then null else cardinality(r.series_ids) end, r.created_at,
         exists (select 1 from public.memberships m join public.spaces s on s.id = m.space_id
                  where m.space_id = r.space_id and m.user_id = r.user_id and m.status = 'active' and s.status = 'active')
    from public.pause_requests r
   where r.status = 'waiting' $f$;
