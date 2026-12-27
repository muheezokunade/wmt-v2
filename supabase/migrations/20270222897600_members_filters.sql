-- MEMBERS-FILTERS (Reviewer, #830 27 Dec 08:18, part B): Admin › Members gets three filters (New, Paused with the last day,
-- Nothing to tick), and the owner sees each member's WhatsApp number under their name. Still one call for the whole list.
--
-- admin_members gains:
--   paused_until   the last day of the full pause the member is on today; null when they aren't on one.
--   nothing_to_tick an active member, not on a full pause, with no action or prayer to tick today (Reviewer, 08:47:
--                  Muheez asked for "everyone without active tasks"): {"why": "no_goals" | "starts" | "paused" | null,
--                  "on": the first day, for "starts"}. Null when they have something to tick. Someone whose actions are
--                  set aside by their own excused days is never in it, and nothing hints at it (private.nothing_to_tick).
--   whatsapp       the owner only, and only when the screen asks (p_numbers): the number in member_whatsapp's order (the
--                  confirmed one, then the Join form's, then the moved one). Each such read leaves one log line
--                  ('members.whatsapp_listed', how many had a number, never a number). An admin never gets it.
-- admin_members writes that log line, so it is no longer STABLE.

-- The Join form's number is found by the account's email in any case: an index, so 1,000 members stay one quick read.
create index if not exists website_registrations_space_email_lower on public.website_registrations (space_id, lower(email));

-- Why someone has nothing to tick today, where admins may already know it; null when they have something, and null too
-- when their own excused days set their actions aside (excused days wait, and nobody is told).
create function private.nothing_to_tick(p_space uuid, p_user uuid, p_day date)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_excused boolean;
  v_partial boolean;
  v_aside text[];
  v_starts date;
begin
  -- Their first counted day is still to come (RULES-FIRST): nothing shows yet.
  if not private.shows_on(p_space, p_user, p_day) then
    return jsonb_build_object('why', 'starts', 'on', (select r.first_day from private.rules_first r
                                                       where r.space_id = p_space and r.user_id = p_user and p_day >= r.since
                                                       order by r.since desc limit 1));
  end if;
  -- What today holds before anything is set aside, as private.tasks_on reads it (kept in step with it), and why each one
  -- is set aside. Read once per member: most have neither excused days nor a partial pause, and then nothing is set aside.
  v_excused := private.is_excused(p_user, p_day);
  v_partial := exists (select 1 from public.pause_requests r
                        where r.space_id = p_space and r.user_id = p_user and r.status = 'approved' and not r.all_actions
                          and p_day between r.effective_from and r.end_day);
  select array_agg(case when not v_excused and not v_partial then null
                        else private.set_aside_reason(p_space, p_user, t.series_id, t.excused, p_day) end) into v_aside
    from public.tasks t
    left join public.goals g on g.id = t.goal_id
   where t.space_id = p_space and t.owner_id = p_user
     and t.builtin is distinct from 'taraweeh'
     and (case when t.builtin is not null
               then coalesce((select s.salah_built_in from public.space_settings s where s.space_id = p_space), false)
               else g.month = date_trunc('month', p_day)::date and (g.dropped_from is null or p_day < g.dropped_from)
          end)
     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
     and case t.schedule
           when 'daily' then true
           when 'weekdays' then extract(isodow from p_day) between 1 and 5
           else extract(dow from p_day)::smallint = any (t.days)
         end;
  if array_position(v_aside, null) is not null then return null; end if;   -- something to tick
  if 'excused' = any (v_aside) then return null; end if;   -- their own excused days: not in the list, and nothing hints at it
  if 'paused' = any (v_aside) then return jsonb_build_object('why', 'paused'); end if;
  -- Actions that start on a later day.
  select min(t.effective_from) into v_starts
    from public.tasks t
    left join public.goals g on g.id = t.goal_id
   where t.space_id = p_space and t.owner_id = p_user and t.effective_from > p_day
     and t.builtin is distinct from 'taraweeh'
     and (t.builtin is not null or (g.month >= date_trunc('month', p_day)::date and g.dropped_from is null));
  if v_starts is not null then return jsonb_build_object('why', 'starts', 'on', v_starts); end if;
  if not exists (select 1 from public.goals g
                  where g.space_id = p_space and g.owner_id = p_user and g.month = date_trunc('month', p_day)::date
                    and (g.dropped_from is null or p_day < g.dropped_from)) then
    return jsonb_build_object('why', 'no_goals');
  end if;
  return jsonb_build_object('why', null);
end;
$$;
revoke all on function private.nothing_to_tick(uuid, uuid, date) from public, anon, authenticated;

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
