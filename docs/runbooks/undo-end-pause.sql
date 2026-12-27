-- Undo END-PAUSE (20270222899000) by itself: admins can no longer end or cancel a pause from the app, and the check before
-- a pause shows no tick counts. Pauses already ended stay as they were left (the pauses put back for the days kept paused
-- stay; their fee dates stay moved). The new columns on pause_requests stay, with what they recorded; nothing reads them.
-- Run as one transaction. It stops, changing nothing, if a later update has changed these functions since.
begin;

drop function public.admin_end_pause(uuid, boolean, text);
drop function public.admin_end_pause_preview(uuid);
drop function public.admin_member_ticks(uuid, uuid);
drop function private.end_pause_steps(uuid, boolean, uuid);
drop function private.end_pause_fee(uuid, uuid);

do $$
declare
  f record;
  v_old text;
  v_new text;
begin
  for f in select * from (values
    ('private.pause_cancelled_leave_returns()',
     'and day >= greatest(private.member_date(new.space_id, new.user_id),   -- END-PAUSE: after the days kept paused
                                 coalesce(nullif(current_setting(''wmt.pause_kept_until'', true), '''')::date + 1, ''-infinity''::date))',
     'and day >= private.member_date(new.space_id, new.user_id)'),
    ('private.pause_cancelled_leave_returns()',
     $o$case when coalesce(current_setting('wmt.pause_kept_until', true), '') <> ''
             then 'An admin ended your pause, and your leave for that day couldn''t be booked again: no leave days are left that month.'
             else 'You cancelled your pause, and your leave for that day couldn''t be booked again: no leave days are left that month.' end,$o$,
     $n$'You cancelled your pause, and your leave for that day couldn''t be booked again: no leave days are left that month.',$n$),
    ('private.queue_due_notifications()', $o$      -- FIRST-PRAYERS (Reviewer, c602): on the prayers' first day the evening notices count only their own actions,
      -- so neither is sent once those are enough, and "You need 4 more" never counts a prayer.
      if v_local::time >= time '20:00' and private.is_first_prayer_day(m.space_id, m.user_id, v_day) then
        select count(*) filter (where t.builtin is null), count(*) filter (where t.builtin is null and d.done) into v_total, v_done
          from private.tasks_on(m.space_id, m.user_id, v_day) t
          left join public.task_days d on d.task_id = t.id and d.day = v_day;
        v_need := greatest(1, ceil(v_standard * v_total / 100.0)::int - v_done);
      end if;
$o$, ''),
    ('public.pause_requests_for_admin(uuid)',
     $o$'member', jsonb_build_object('id', r.user_id, 'first_name', pr.first_name, 'time_zone', pr.time_zone, 'gender', pr.gender),
             -- END-PAUSE: the member's today while it can still be ended (running, booked, or "a mistake" on its last day).
             'ending', case when r.status = 'approved' and r.ended_early_on is null
                                 and (r.end_day > private.member_date(r.space_id, r.user_id)
                                      or (r.end_day = private.member_date(r.space_id, r.user_id) and r.pause_id is not null
                                          and (coalesce(r.effective_from, r.start_day) < r.end_day
                                               or (coalesce(r.decided_at, r.created_at) at time zone private.member_time_zone(r.space_id, r.user_id))::date = r.end_day)))
                            then jsonb_build_object('today', private.member_date(r.space_id, r.user_id)) end,
             'ended_early_on', r.ended_early_on, 'end_counted', r.end_counted,$o$,
     $n$'member', jsonb_build_object('id', r.user_id, 'first_name', pr.first_name, 'time_zone', pr.time_zone),$n$)
  ) as v (fn, now_text, was_text)
  loop
    v_old := pg_get_functiondef(f.fn::regprocedure);
    v_new := replace(v_old, f.now_text, f.was_text);
    if v_new = v_old then raise exception 'undo END-PAUSE: % has changed since; undo it by hand', f.fn; end if;
    execute v_new;
  end loop;
end $$;

commit;
