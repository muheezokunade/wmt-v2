-- Undo MEMBERS-FILTERS (20270222897600) by itself: admin_members goes back to main's exactly (one argument, STABLE, no
-- paused_until, nothing_to_tick or numbers, and no log line), and the Join form's email index goes. The log lines already
-- written stay. Undo the screen with the PR's revert first, so no build asks for the second argument.
-- Run as one transaction. It stops, changing nothing, if a later update has changed admin_members since.
begin;

do $undo$
declare
  v_def text := pg_get_functiondef('public.admin_members(uuid, boolean)'::regprocedure);
  v_steps text[][] := array[
    array['CREATE OR REPLACE FUNCTION public.admin_members(p_space uuid)',
          'CREATE OR REPLACE FUNCTION public.admin_members(p_space uuid, p_numbers boolean DEFAULT false)'],
    array[' STABLE SECURITY DEFINER', ' SECURITY DEFINER'],   -- it writes a log line now: not STABLE
    -- Each member's day, overdue check and last tick once, not again for every column that uses them (the plan at 1,000
    -- members ran member_date up to eight times a member, and the other two three times). Same rows, same order.
    array['cross join lateral (select private.member_date(p_space, m.user_id) as today) d',
          'cross join lateral (select private.member_date(p_space, m.user_id) as today offset 0) d'],
    array[$a$and s.status = 'blocked' and s.ended_at is null) as blocked) blk$a$,
          $a$and s.status = 'blocked' and s.ended_at is null) as blocked offset 0) blk$a$],
    array['m.created_at)) / 86400)::int as quiet_days) q', 'm.created_at)) / 86400)::int as quiet_days offset 0) q'],
    array[$a$  v_owner boolean := private.is_owner(p_space);
begin$a$, $a$  v_owner boolean := private.is_owner(p_space);
  v_out jsonb;
begin$a$],
    array['  return coalesce((', '  v_out := coalesce(('],
    array[$a$               private.on_full_pause(p_space, m.user_id) as paused,
$a$, $a$               private.on_full_pause(p_space, m.user_id) as paused,
               -- MEMBERS-FILTERS: the last day of today's full pause; why there's nothing to tick today; the owner's numbers.
               (select max(pz.end_day) from public.pauses pz
                 where pz.space_id = p_space and pz.user_id = m.user_id and pz.cancelled_at is null
                   and d.today between pz.start_day and pz.end_day) as paused_until,
               case when m.status = 'active' and not exists (
                      select 1 from public.pauses pz where pz.space_id = p_space and pz.user_id = m.user_id and pz.cancelled_at is null
                         and d.today between pz.start_day and pz.end_day)
                    then private.nothing_to_tick(p_space, m.user_id, d.today) end as nothing_to_tick,
               case when v_owner and p_numbers then coalesce(
                 (select c.phone from public.whatsapp_contacts c
                   where c.user_id = m.user_id and c.verified_at is not null and c.stopped_at is null),
                 (select private.whatsapp_e164(r.whatsapp) from public.website_registrations r
                   where r.space_id = p_space and lower(r.email) = lower(u.email) and private.whatsapp_e164(r.whatsapp) is not null
                   order by r.created_at desc limit 1),
                 (select w.phone from private.moved_whatsapp w where w.user_id = m.user_id)) end as whatsapp,
$a$],
    array[$a$      ) x), '[]'::jsonb);
end;$a$, $a$      ) x), '[]'::jsonb);
  -- MEMBERS-FILTERS: one line each time the owner's list with numbers is read; how many had one, never a number.
  if v_owner and p_numbers then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (p_space, private.current_user_id(), 'members.whatsapp_listed', 'memberships',
            jsonb_build_object('with_number', (select count(*) from jsonb_array_elements(v_out) e where e ->> 'whatsapp' is not null)));
  end if;
  return v_out;
end;$a$]];
  i int;
begin
  for i in reverse array_length(v_steps, 1) .. 1 loop
    if position(v_steps[i][2] in v_def) = 0 then
      raise exception 'undo MEMBERS-FILTERS: public.admin_members has changed since (step %); undo by hand', i;
    end if;
    v_def := replace(v_def, v_steps[i][2], v_steps[i][1]);
  end loop;
  drop function public.admin_members(uuid, boolean);
  execute v_def;
end $undo$;
revoke all on function public.admin_members(uuid) from public, anon;
grant execute on function public.admin_members(uuid) to authenticated, service_role;
drop index if exists public.website_registrations_space_email_lower;
drop function private.nothing_to_tick(uuid, uuid, date);

commit;
