-- F19-R2 and F19-R3 (F-19 review, #381): a member who leaves a Space, or is removed from it, kept the
-- access their family, buddy, mentor and pardon-panel rows gave them, because nothing closes those rows
-- when a membership ends. Shown on a local database before this change:
--   * a removed reviewer could still vote, and two removed reviewers granted a pardon (15 coins paid,
--     the missed day re-closed); the panel size counted them too;
--   * a removed member could still nudge their old family (notification, XP), post in the family
--     thread, and read the family's posts and anything shared with their family, buddy or mentor.
-- The fix checks the membership where the access is decided, so no rows are changed or deleted and a
-- member who rejoins gets the same family back: each helper below now also requires the caller (or,
-- for current_family, the member asked about) to hold an active membership in that Space, and the
-- pardon panel counts only reviewers who are still active members. Bodies are copied from the live
-- definitions with only those conditions added.

-- Who is on a Space's pardon panel now: an active reviewer row and an active membership.
create function private.on_pardon_panel(p_space uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pardon_reviewers pr
                  where pr.space_id = p_space and pr.user_id = p_user and pr.active)
     and exists (select 1 from public.memberships m
                  where m.space_id = p_space and m.user_id = p_user and m.status = 'active')
$$;
revoke all on function private.on_pardon_panel(uuid, uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.is_family_member(p_family uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.buddy_family_members m
     where m.family_id = p_family and m.user_id = private.current_user_id()
       and (m.left_on is null or m.left_on > private.member_today(m.user_id))
       and private.is_member(m.space_id)
  )
$function$;

CREATE OR REPLACE FUNCTION private.shares_family(p_user uuid, p_space uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
      from public.buddy_family_members mine
      join public.buddy_family_members theirs on theirs.family_id = mine.family_id
     where mine.user_id = private.current_user_id()
       and mine.space_id = p_space
       and theirs.space_id = p_space
       and theirs.user_id = p_user
       and (mine.left_on is null or mine.left_on > private.member_today(mine.user_id))
       and (theirs.left_on is null or theirs.left_on > private.member_today(mine.user_id))
  )
  and private.is_member(p_space)
  and exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_user and m.status = 'active')
$function$;

CREATE OR REPLACE FUNCTION private.current_family(p_user uuid, p_space uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select m.family_id from public.buddy_family_members m
   where m.user_id = p_user and m.space_id = p_space
     and m.joined_on <= private.member_today(p_user)
     and (m.left_on is null or m.left_on > private.member_today(p_user))
     and exists (select 1 from public.memberships ms where ms.space_id = p_space and ms.user_id = p_user and ms.status = 'active')
   limit 1
$function$;

CREATE OR REPLACE FUNCTION private.is_current_buddy(p_space uuid, p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.buddy_pairs bp
     where bp.space_id = p_space and bp.kind = 'buddy'
       and private.current_user_id() in (bp.member_a, bp.member_b) and p_user in (bp.member_a, bp.member_b)
       and p_user <> private.current_user_id()
       and bp.started_on <= private.member_today(private.current_user_id())
       and (bp.ended_on is null or bp.ended_on > private.member_today(private.current_user_id()))
  ) and private.is_member(p_space)
$function$;

CREATE OR REPLACE FUNCTION private.is_current_mentor(p_space uuid, p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.support_plans sp
     where sp.space_id = p_space and sp.user_id = p_user and sp.mentor_id = private.current_user_id()
       and sp.started_on <= private.member_today(p_user)
       and (sp.ended_on is null or sp.ended_on > private.member_today(p_user))
  ) and private.is_member(p_space)
$function$;

CREATE OR REPLACE FUNCTION public.vote_pardon(p_request uuid, p_yes boolean)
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
$function$;

CREATE OR REPLACE FUNCTION public.request_pardon(p_space uuid, p_member uuid, p_day date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if (select count(*) from public.pardon_reviewers where space_id = p_space and active and private.on_pardon_panel(space_id, user_id)) < 3 then
    raise exception 'panel_too_small' using errcode = 'P0001';
  end if;
  if private.lock_coin_balance(p_space, v_user) < 10 then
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
    where pr.space_id = p_space and pr.active and private.on_pardon_panel(pr.space_id, pr.user_id) and pr.user_id not in (p_member, v_user);
  return v_id;
exception when unique_violation then
  raise exception 'already_requested' using errcode = 'P0001';
end;
$function$;

CREATE OR REPLACE FUNCTION public.pardons_to_review(p_space uuid)
 RETURNS TABLE(id uuid, member_name text, buddy_name text, day date, yes integer, no integer, panel integer, my_vote boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select q.id, m.first_name, b.first_name, q.day,
         (select count(*)::int from public.pardon_votes v where v.request_id = q.id and v.yes),
         (select count(*)::int from public.pardon_votes v where v.request_id = q.id and not v.yes),
         (select count(*)::int from public.pardon_reviewers r where r.space_id = p_space and r.active and private.on_pardon_panel(r.space_id, r.user_id)),
         (select v.yes from public.pardon_votes v where v.request_id = q.id and v.reviewer_id = private.current_user_id())
    from public.pardon_requests q
    join public.profiles m on m.id = q.member_id
    left join public.profiles b on b.id = q.requested_by
   where q.space_id = p_space and q.status = 'open'
     and private.on_pardon_panel(p_space, private.current_user_id())
     and private.current_user_id() not in (q.member_id, coalesce(q.requested_by, '00000000-0000-0000-0000-000000000000'::uuid))
   order by q.created_at
$function$;

CREATE OR REPLACE FUNCTION private.expire_pardons()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
  n integer := 0;
begin
  for r in select * from public.pardon_requests
            where status = 'open' and created_at <= now() - interval '7 days'
            for update skip locked loop
    update public.pardon_requests set status = 'rejected', decided_at = now() where id = r.id;
    if r.requested_by is not null then
      perform private.settle('coin_ledger', r.space_id, r.requested_by, 'pardon:' || r.id || ':expired', 10,
                             'Pardon request expired: your 10 coins back', r.day);
    end if;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (r.space_id, null, 'pardon.expired', 'pardon_requests', r.id, jsonb_build_object('refunded', r.requested_by is not null));
    perform private.queue_notification(r.space_id, u, 'system', 'Pardon request expired',
              'The panel didn''t decide within 7 days, so the pardon for ' || to_char(r.day, 'Dy FMDD Mon') || ' wasn''t granted.'
              || case when u = r.requested_by then ' Your 10 coins are back.' else '' end,
              '/you/grace', 'pardon-expired:' || r.id || ':' || u)
       from (select unnest(array_remove(array[r.member_id, r.requested_by], null)) as u
             union
             select pr.user_id from public.pardon_reviewers pr
              where pr.space_id = r.space_id and pr.active and private.on_pardon_panel(pr.space_id, pr.user_id) and pr.user_id not in (r.member_id, coalesce(r.requested_by, r.member_id))) people;
    n := n + 1;
  end loop;
  return n;
end;
$function$;
