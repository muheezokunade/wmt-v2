-- MEMBERS-FILTERS (Reviewer, #830 27 Dec 08:18, part B): Admin › Members gets three filters (New, Paused with the last day,
-- Nothing today), and the owner sees each member's WhatsApp number under their name. Still one call for the whole list.
--
-- admin_members gains:
--   paused_until   the last day of the full pause the member is on today; null when they aren't on one.
--   nothing_today  true for an active member with no tick yet today, in their own day. No reason is given here, whatever
--                  it is (excused days wait and nobody is told); the screen shows only a pause.
--   whatsapp       the owner only, and only when the screen asks (p_numbers): the number in member_whatsapp's order (the
--                  confirmed one, then the Join form's, then the moved one). Each such read leaves one log line
--                  ('members.whatsapp_listed', how many had a number, never a number). An admin never gets it.
-- admin_members writes that log line, so it is no longer STABLE.

-- The Join form's number is found by the account's email in any case: an index, so 1,000 members stay one quick read.
create index if not exists website_registrations_space_email_lower on public.website_registrations (space_id, lower(email));

do $$
declare
  v_def text := pg_get_functiondef('public.admin_members(uuid)'::regprocedure);
  v_new text := v_def;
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
               -- MEMBERS-FILTERS: the last day of today's full pause; whether they've ticked nothing yet today; the owner's numbers.
               (select max(pz.end_day) from public.pauses pz
                 where pz.space_id = p_space and pz.user_id = m.user_id and pz.cancelled_at is null
                   and d.today between pz.start_day and pz.end_day) as paused_until,
               (m.status = 'active' and not exists (
                  select 1 from public.task_days td
                   where td.owner_id = m.user_id and td.day = d.today and td.space_id = p_space and td.done)) as nothing_today,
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
  for i in 1 .. array_length(v_steps, 1) loop
    if position(v_steps[i][1] in v_new) = 0 then
      raise exception 'MEMBERS-FILTERS: public.admin_members has changed (step %); update this migration', i;
    end if;
    v_new := replace(v_new, v_steps[i][1], v_steps[i][2]);
  end loop;
  drop function public.admin_members(uuid);
  execute v_new;
end $$;
revoke all on function public.admin_members(uuid, boolean) from public, anon;
grant execute on function public.admin_members(uuid, boolean) to authenticated, service_role;
