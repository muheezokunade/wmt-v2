-- D-12 (audit, 6 Dec): a free day added for today also re-closes members whose day had already closed
-- (members east of the Space's clock): their day becomes free and its missed-day items are voided.
create or replace function public.add_free_day(p_space uuid, p_day date, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.has_role(p_space, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_day < private.space_today(p_space) then raise exception 'day_passed' using errcode = 'P0001'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 2 then raise exception 'reason_needed' using errcode = 'P0001'; end if;
  insert into public.free_days (space_id, day, reason, created_by)
  values (p_space, p_day, btrim(p_reason), private.current_user_id());
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'free_day.added', 'free_days', null,
          jsonb_build_object('day', p_day, 'reason', btrim(p_reason)));
  -- Audit (6 Dec): members ahead of the Space's clock may have closed this day already (as missed, with
  -- items owed). Close it again for them: it becomes free, and the day engine voids those items.
  perform private.close_member_day(p_space, r.user_id, p_day)
     from public.day_results r where r.space_id = p_space and r.day = p_day and r.status <> 'free';
exception when unique_violation then
  raise exception 'already_free' using errcode = 'P0001';
end;
$$;
