-- D-06 (audit, 6 Dec): pardons.
-- 1. The strict majority is of the panel members who may vote (not the member, not their buddy).
--    Counting them meant, for example, a panel of 4 with the buddy on it could never decide.
-- 2. Panel members are told a request is waiting; the member and the buddy are told the result.
create or replace function public.request_pardon(p_space uuid, p_member uuid, p_day date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_id uuid;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_member = v_user then raise exception 'own_pardon' using errcode = 'P0001'; end if;
  if private.current_buddy(p_space, p_member) is distinct from v_user then raise exception 'not_the_buddy' using errcode = '42501'; end if;
  if not coalesce((select standin_pardon from public.space_settings where space_id = p_space), true) then
    raise exception 'pardons_off' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.day_results where space_id = p_space and user_id = p_member and day = p_day and status = 'missed') then
    raise exception 'not_missed' using errcode = 'P0001';
  end if;
  if p_day < private.member_date(p_space, p_member) - 7 then raise exception 'too_late' using errcode = 'P0001'; end if;
  if (select count(*) from public.pardon_reviewers where space_id = p_space and active) < 3 then
    raise exception 'panel_too_small' using errcode = 'P0001';
  end if;
  if coalesce((select coins from public.member_stats where space_id = p_space and user_id = v_user), 0) < 10 then
    raise exception 'not_enough_coins' using errcode = 'P0001';
  end if;
  insert into public.pardon_requests (space_id, member_id, day, requested_by) values (p_space, p_member, p_day, v_user)
  returning id into v_id;
  perform private.settle('coin_ledger', p_space, v_user, 'pardon:' || v_id, -10, 'Stood in for your buddy''s pardon', p_day);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'pardon.requested', 'pardon_requests', v_id, jsonb_build_object('member', p_member, 'day', p_day));
  -- Audit (6 Dec): the panel members who may vote are told a request is waiting.
  perform private.queue_notification(p_space, pr.user_id, 'system', 'A pardon request needs your vote',
            'Open Grace to vote yes or no.', '/you/grace', 'pardon-vote:' || v_id || ':' || pr.user_id)
     from public.pardon_reviewers pr
    where pr.space_id = p_space and pr.active and pr.user_id not in (p_member, v_user);
  return v_id;
exception when unique_violation then
  raise exception 'already_requested' using errcode = 'P0001';
end;
$$;

create or replace function public.vote_pardon(p_request uuid, p_yes boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  r public.pardon_requests;
  v_panel integer;
  v_yes integer;
  v_no integer;
begin
  select * into r from public.pardon_requests where id = p_request for update;
  if r.id is null or not exists (select 1 from public.pardon_reviewers where space_id = r.space_id and user_id = v_user and active) then
    raise exception 'not_on_panel' using errcode = '42501';
  end if;
  if v_user in (r.member_id, r.requested_by) or private.current_buddy(r.space_id, r.member_id) = v_user then
    raise exception 'own_buddy' using errcode = 'P0001';
  end if;
  if r.status <> 'open' then raise exception 'decided' using errcode = 'P0001'; end if;
  insert into public.pardon_votes (request_id, space_id, reviewer_id, yes) values (p_request, r.space_id, v_user, p_yes)
  on conflict (request_id, reviewer_id) do update set yes = excluded.yes;

  -- Audit (6 Dec): the majority is of the reviewers who may vote. The member and their buddy can't, so
  -- counting them made a small panel unable to reach a decision (the request stayed open for ever).
  select count(*) into v_panel from public.pardon_reviewers
   where space_id = r.space_id and active
     and user_id not in (r.member_id, coalesce(r.requested_by, r.member_id))
     and user_id is distinct from private.current_buddy(r.space_id, r.member_id);
  select count(*) filter (where yes), count(*) filter (where not yes) into v_yes, v_no from public.pardon_votes where request_id = p_request;
  if v_yes * 2 > v_panel then
    update public.pardon_requests set status = 'granted', decided_at = now() where id = p_request;
    perform private.settle('coin_ledger', r.space_id, r.requested_by, 'pardon:' || r.id || ':granted', 15,
                           'Pardon granted: 10 back and 5 for standing in', r.day);
    perform private.close_member_day(r.space_id, r.member_id, r.day);
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (r.space_id, null, 'pardon.granted', 'pardon_requests', r.id, jsonb_build_object('yes', v_yes, 'panel', v_panel));
    perform private.queue_notification(r.space_id, u, 'system', 'Pardon granted',
              'The panel granted the pardon for ' || to_char(r.day, 'Dy FMDD Mon') || '.', '/you/grace', 'pardon-decided:' || r.id || ':' || u)
       from unnest(array_remove(array[r.member_id, r.requested_by], null)) u;
    return 'granted';
  elsif (v_panel - v_no) * 2 <= v_panel then
    update public.pardon_requests set status = 'rejected', decided_at = now() where id = p_request;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (r.space_id, null, 'pardon.rejected', 'pardon_requests', r.id, jsonb_build_object('no', v_no, 'panel', v_panel));
    perform private.queue_notification(r.space_id, u, 'system', 'Pardon not granted',
              'The panel didn''t grant the pardon for ' || to_char(r.day, 'Dy FMDD Mon') || '.', '/you/grace', 'pardon-decided:' || r.id || ':' || u)
       from unnest(array_remove(array[r.member_id, r.requested_by], null)) u;
    return 'rejected';
  end if;
  return 'open';
end;
$$;
