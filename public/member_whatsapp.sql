-- public.member_whatsapp(p_space uuid, p_user uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222800000_owner_only.sql
--   20270222897500_whatsapp_numbers.sql

CREATE OR REPLACE FUNCTION public.member_whatsapp(p_space uuid, p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := private.current_user_id();
  v_owner boolean := private.is_owner(p_space);
  v_phone text;
begin
  perform private.require_admin(p_space);
  if not exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_user) then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  if not v_owner then
    perform pg_advisory_xact_lock(hashtext('member_whatsapp:' || v_me::text));
    if (select count(*) from public.audit_log a where a.space_id = p_space and a.actor_id = v_me and a.action = 'member.whatsapp_shown'
          and a.created_at > now() - interval '24 hours') >= 20 then
      raise exception 'whatsapp_limit' using errcode = 'P0001';
    end if;
  end if;
  select c.phone into v_phone from public.whatsapp_contacts c
   where c.user_id = p_user and c.verified_at is not null and c.stopped_at is null
   order by c.verified_at desc limit 1;
  -- WHATSAPP-NUMBERS: else the number given on the Join form (matched by the account's email), else the moved one.
  if v_phone is null then
    select private.whatsapp_e164(r.whatsapp) into v_phone
      from public.website_registrations r join auth.users u on lower(u.email) = lower(r.email)
     where u.id = p_user and r.space_id = p_space and private.whatsapp_e164(r.whatsapp) is not null
     order by r.created_at desc limit 1;
  end if;
  if v_phone is null then
    select w.phone into v_phone from private.moved_whatsapp w where w.user_id = p_user;
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_me, 'member.whatsapp_shown', 'profiles', p_user, jsonb_build_object('found', v_phone is not null));
  return jsonb_build_object('whatsapp', v_phone,
    'left_today', case when v_owner then null else 20 - (select count(*) from public.audit_log a where a.space_id = p_space and a.actor_id = v_me
                                                           and a.action = 'member.whatsapp_shown' and a.created_at > now() - interval '24 hours') end);
end;
$function$;
