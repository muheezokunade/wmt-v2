-- public.member_whatsapp(p_space uuid, p_user uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222800000_owner_only.sql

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
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_me, 'member.whatsapp_shown', 'profiles', p_user, jsonb_build_object('found', v_phone is not null));
  return jsonb_build_object('whatsapp', v_phone,
    'left_today', case when v_owner then null else 20 - (select count(*) from public.audit_log a where a.space_id = p_space and a.actor_id = v_me
                                                           and a.action = 'member.whatsapp_shown' and a.created_at > now() - interval '24 hours') end);
end;
$function$;
