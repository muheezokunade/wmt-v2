-- COACH: closes "Plan with me" for everyone at once: no more calls to the model, and nothing about it on any screen.
-- Safe at any time. Nobody's chats, agreements or saved goals change, and anyone who agreed can still stop and delete in
-- You › Settings. The list stays as it is. A second run changes nothing. Prints counts only.
begin;
do $$
declare v_on boolean := (select enabled from public.platform_flags where key = 'coach');
begin
  if v_on is null then raise exception 'COACH: the switch is missing'; end if;
  update private.coach_settings set calls_on = false where calls_on;
  if v_on then
    update public.platform_flags set enabled = false, reason = 'Off: the coach is closed for now', updated_at = now() where key = 'coach';
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values ((select id from public.spaces where slug = 'wmt'), null, 'platform_flag.set', 'platform_flags',
            jsonb_build_object('key', 'coach', 'from', true, 'to', false, 'by', 'one-off'));
  end if;
end $$;
commit;
select (select calls_on from private.coach_settings) as calls_on,
       (select enabled from public.platform_flags where key = 'coach') as flag_on,
       (select count(*) from private.coach_people) as people_on_the_list;
