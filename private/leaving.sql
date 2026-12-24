-- private.leaving(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222260000_leave_group.sql

CREATE OR REPLACE FUNCTION private.leaving(p_space uuid, p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_now timestamptz := private.rules_now();
  v_role public.space_role;
  sp public.spaces;
  s public.subscriptions;
  v_until timestamptz;
  v_trial boolean;
begin
  select m.role into v_role from public.memberships m where m.space_id = p_space and m.user_id = p_user and m.status = 'active';
  select * into sp from public.spaces where id = p_space;
  if v_role is null or sp.status <> 'active' then raise exception 'not_allowed' using errcode = '42501'; end if;

  -- They cancelled, or left, already: that date stands.
  select x.access_until, x.in_trial into v_until, v_trial from public.membership_exits x
   where x.space_id = p_space and x.user_id = p_user and x.ended_at is null
   order by x.cancelled_at desc limit 1;
  if v_until is not null then return jsonb_build_object('why', 'already', 'until', v_until, 'trial', v_trial); end if;

  if v_role = 'owner' then return jsonb_build_object('why', 'owner', 'until', null); end if;
  if not exists (select 1 from public.memberships m join public.spaces o on o.id = m.space_id and o.status = 'active'
                  where m.user_id = p_user and m.status = 'active' and m.space_id <> p_space) then
    return jsonb_build_object('why', 'only_group', 'until', null);
  end if;
  -- A group they're on their way out of won't be there to stay in.
  if not exists (select 1 from public.memberships m join public.spaces o on o.id = m.space_id and o.status = 'active'
                  where m.user_id = p_user and m.status = 'active' and m.space_id <> p_space
                    and not exists (select 1 from public.membership_exits x where x.space_id = m.space_id and x.user_id = p_user and x.ended_at is null)) then
    return jsonb_build_object('why', 'leaving_other', 'until', null);
  end if;
  select * into s from public.subscriptions
   where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended') order by created_at desc limit 1;
  if s.id is not null and sp.slug = 'wmt' then return jsonb_build_object('why', 'cancel_first', 'until', null); end if;
  -- The same rule as cancelling (F18-11): no payment can land on a membership they've just left.
  if exists (select 1 from public.payments x
              where x.space_id = p_space and x.user_id = p_user and x.kind = 'membership' and x.status = 'pending'
                and x.created_at > v_now - case when x.reference like 'wmt\_r%' then interval '1 day' else interval '1 hour' end) then
    return jsonb_build_object('why', 'payment_in_progress', 'until', null);
  end if;
  return jsonb_build_object('why', null, 'until', case when s.current_period_end > v_now then s.current_period_end end);
end;
$function$;
