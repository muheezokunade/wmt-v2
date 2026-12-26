-- private.join_membership(p_space uuid, p_user uuid, p_role space_role, p_details jsonb, p_friend text, p_refuse text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222160000_join_direct.sql
--   20270222167000_rules_first.sql
--   20270222350000_join_answers.sql
--   20270222890000_first_day.sql

CREATE OR REPLACE FUNCTION private.join_membership(p_space uuid, p_user uuid, p_role space_role, p_details jsonb, p_friend text DEFAULT NULL::text, p_refuse text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_space_status text;
  v_membership_id uuid;
  v_member_status text;
begin
  select status into v_space_status from public.spaces where id = p_space;
  if v_space_status is distinct from 'active' then
    raise exception 'space_closed';
  end if;

  select id, status into v_membership_id, v_member_status
    from public.memberships
   where space_id = p_space and user_id = p_user
     for update;

  if v_member_status = 'active' then
    return 'already';
  end if;
  if v_member_status = 'removed' then
    raise exception 'removed';
  end if;
  if v_member_status = 'deactivated' then
    raise exception 'deactivated';
  end if;
  if p_refuse is not null then
    raise exception '%', p_refuse;
  end if;

  if v_member_status = 'left' then
    update public.memberships set status = 'active', role = p_role where id = v_membership_id;
  else
    insert into public.memberships (space_id, user_id, role)
    values (p_space, p_user, p_role)
    returning id into v_membership_id;
    -- INVITE-1: only a first join records who invited her.
    perform private.record_friend_invite(p_space, p_user, p_friend);
  end if;

  -- RULES-FIRST: nothing counts until they accept the rules.
  if not exists (select 1 from public.covenant_acceptances where space_id = p_space and user_id = p_user) then
    insert into private.rules_first (space_id, user_id, since, counts_from)
    values (p_space, p_user, private.member_date(p_space, p_user),
            (select max(f.first_day) from private.season_first_days f join public.space_settings ss on ss.space_id = f.space_id
              where f.space_id = p_space and f.season = any (ss.open_seasons)
                and private.member_date(p_space, p_user) >= f.signups_from))   -- NEWCOMERS
    on conflict (space_id, user_id) do nothing;
  end if;

  -- JOIN-ANSWERS: the welcome starts with what they already told the Join page.
  perform private.fill_from_place(p_space, p_user);

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_user, 'membership.join', 'memberships', v_membership_id,
          coalesce(p_details, '{}'::jsonb) || jsonb_build_object('role', p_role, 'rejoined', v_member_status = 'left'));

  return case when v_member_status = 'left' then 'rejoined' else 'joined' end;
end;
$function$;
