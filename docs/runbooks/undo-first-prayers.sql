-- Undo FIRST-PRAYERS (20270222898000) by itself: the first day the prayers count is judged like any other day again, with
-- no notice and no line on Today. Days already closed keep what the close stored unless they are closed again.
-- Run as one transaction. It stops, changing nothing, if a later update has changed these functions since.
begin;

do $$
declare
  f record;
  v_old text;
  v_new text;
begin
  for f in select * from (values
    ('private.close_member_day(uuid, uuid, date)',
'  -- FIRST-PRAYERS: on the first day the prayers count, unticked prayers can''t make the day a missed one.
  if v_status in (''missed'', ''met'') and not v_blocked and v_total > 0 and private.is_first_prayer_day(p_space, p_user, p_day) then
    select j.status::public.day_status, j.total, j.done, j.pct, j.must_missed into v_status, v_total, v_done, v_pct, v_must_missed
      from private.first_prayers_judge(p_space, p_user, p_day) j;
  end if;

'),
    ('public.my_day(uuid)',
     chr(10) || $n$    'prayers_first', private.is_first_prayer_day(p_space, v_user, v_day),   -- FIRST-PRAYERS$n$),
    ('private.queue_due_notifications()',
'      -- FIRST-PRAYERS: the morning the five prayers first count.
      if v_local::time >= time ''05:30'' and v_local::time < time ''09:00''
         and private.is_first_prayer_day(m.space_id, m.user_id, v_day) then
        perform private.queue_notification(m.space_id, m.user_id, ''system'', ''Your five daily prayers count from today'',
          ''Tick each one after you pray it.'', ''/today'', ''prayers-first:'' || v_day);
        v_queued := v_queued + 1;
      end if;
')
  ) as v (fn, added)
  loop
    v_old := pg_get_functiondef(f.fn::regprocedure);
    v_new := replace(v_old, f.added, '');
    if v_new = v_old then raise exception 'undo FIRST-PRAYERS: % has changed since; undo it by hand', f.fn; end if;
    execute v_new;
  end loop;
end $$;

drop function private.first_prayers_judge(uuid, uuid, date);
drop function private.day_status_of(integer, integer, boolean, integer, boolean);
drop function private.is_first_prayer_day(uuid, uuid, date);
drop function private.prayers_count_on(uuid, uuid, date);

commit;
