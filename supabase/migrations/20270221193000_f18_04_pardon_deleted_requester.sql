-- F18-04 (F-18 review, #271): a pardon couldn't be granted once its requester had deleted her account.
--
-- pardon_requests.requested_by is set null when the buddy who stood in deletes her account
-- (DEC-32). The deciding yes vote then paid the +15 to a null member, which failed
-- (coin_ledger.user_id is not null): the vote errored, the request stayed open until the 7-day
-- expiry rejected it, and the member's missed day was never pardoned though the panel had voted
-- yes. expire_pardons already skips the refund when requested_by is null; the grant now does the
-- same. Built on #383's vote_pardon (F19-R2), so this merges after #383.

create or replace function public.vote_pardon(p_request uuid, p_yes boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  r public.pardon_requests;
  v_panel integer;
  v_yes integer;
  v_no integer;
begin
  select * into r from public.pardon_requests where id = p_request for update;
  if r.id is null or not private.on_pardon_panel(r.space_id, v_user) then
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
   where space_id = r.space_id and active and private.on_pardon_panel(space_id, user_id)
     and user_id not in (r.member_id, coalesce(r.requested_by, r.member_id))
     and user_id is distinct from private.current_buddy(r.space_id, r.member_id);
  select count(*) filter (where yes), count(*) filter (where not yes) into v_yes, v_no from public.pardon_votes
   where request_id = p_request and private.on_pardon_panel(r.space_id, reviewer_id);
  if v_yes * 2 > v_panel then
    update public.pardon_requests set status = 'granted', decided_at = now() where id = p_request;
    -- F18-04: the requester may have deleted her account since asking (requested_by is then null).
    -- There is no one to pay, but the pardon still stands.
    if r.requested_by is not null then
      perform private.settle('coin_ledger', r.space_id, r.requested_by, 'pardon:' || r.id || ':granted', 15,
                             'Pardon granted: 10 back and 5 for standing in', r.day);
    end if;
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
$function$;
