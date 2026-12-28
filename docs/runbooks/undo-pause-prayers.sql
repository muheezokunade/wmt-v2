-- Undo PAUSE-PRAYERS (20270222897000) by itself: the prayers count again on days inside a pause of some actions, and the
-- admin's full pause refuses an overlapping pause of some actions as before. Days already closed don't change; pauses of
-- some actions that a full pause already shortened or cancelled stay so (see audit_log 'pause.replaced_by_full').
-- Run as one transaction. It stops, changing nothing, if a later update has changed these functions since.
begin;

create or replace function private.action_paused(p_space uuid, p_user uuid, p_series uuid, p_day date)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.pause_requests r
     where r.space_id = p_space and r.user_id = p_user and r.status = 'approved' and not r.all_actions
       and p_day between r.effective_from and r.end_day and p_series = any (r.series_ids))
$$;

do $$
declare
  f record;
  v_old text;
  v_new text;
begin
  for f in select * from (values
    ('private.set_aside_on(uuid, uuid, date)',
     '  select private.paused_prayers_on(p_space, p_user, p_day) || coalesce(jsonb_agg(jsonb_build_object(  -- PAUSE-PRAYERS',
     '  select coalesce(jsonb_agg(jsonb_build_object('),
    ('public.pause_requests_for_admin(uuid)',
     $o$'all_actions', r.all_actions,
             'prayers_too', r.all_actions or private.pause_covers_all(r.space_id, r.user_id, r.series_ids, r.start_day, r.end_day),  -- PAUSE-PRAYERS
             'reason', r.reason,$o$,
     $n$'all_actions', r.all_actions, 'reason', r.reason,$n$),
    ('public.admin_create_pause(uuid, uuid, date, date, boolean, uuid[], text)',
     '  if coalesce(p_all_actions, false) then perform private.full_pause_replaces_some(p_space, p_member, p_start, p_end, v_admin); end if;  -- PAUSE-PRAYERS' || chr(10),
     '')
  ) as v (fn, now_text, was_text)
  loop
    v_old := pg_get_functiondef(f.fn::regprocedure);
    v_new := replace(v_old, f.now_text, f.was_text);
    if v_new = v_old then raise exception 'undo PAUSE-PRAYERS: % has changed since; undo it by hand', f.fn; end if;
    execute v_new;
  end loop;
end $$;

drop function private.paused_prayers_on(uuid, uuid, date);
drop function private.prayers_paused(uuid, uuid, date);
drop function private.pause_covers_all(uuid, uuid, uuid[], date, date);
drop function private.full_pause_replaces_some(uuid, uuid, date, date, uuid);

commit;
