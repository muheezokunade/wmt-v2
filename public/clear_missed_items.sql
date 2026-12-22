-- public.clear_missed_items(p_space uuid, p_member uuid, p_day date)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222165000_clear_missed_items.sql

CREATE OR REPLACE FUNCTION public.clear_missed_items(p_space uuid, p_member uuid, p_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin uuid := private.current_user_id();
  v_item public.miss_items;
  v_people uuid[] := '{}';
  v_cleared integer := 0;
  v_own integer := 0;
begin
  perform private.require_admin(p_space);
  for v_item in
    select * from public.miss_items
     where space_id = p_space and member_id = p_member and day = p_day and status in ('open', 'submitted') order by id for update
  loop
    if v_item.owner_id = v_admin then
      v_own := v_own + 1;
      continue;
    end if;
    if v_item.status = 'open' then
      update public.miss_items set status = 'void', voided_at = now(), cleared_at = now() where id = v_item.id;
    else
      update public.miss_items set status = 'confirmed', confirmed_at = now(), confirmed_by = v_admin, cleared_at = now() where id = v_item.id;
      if v_item.kind = 'donation' and v_item.file_id is not null then
        perform private.set_file_retention_from_confirmation(v_item.file_id, now());
      end if;
    end if;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, v_admin, 'miss_item.cleared', 'miss_items', v_item.id,
            jsonb_build_object('kind', v_item.kind, 'member', p_member, 'day', p_day, 'was', v_item.status));
    v_cleared := v_cleared + 1;
    if not v_item.owner_id = any (v_people) then v_people := v_people || v_item.owner_id; end if;
  end loop;
  if v_cleared = 0 then
    raise exception '%', case when v_own > 0 then 'own_item' else 'nothing_owed' end using errcode = 'P0001';
  end if;

  perform private.queue_notification(p_space, x, 'system', 'Cleared by an admin',
            'You no longer owe anything for the missed day on ' || to_char(p_day, 'Dy FMDD Mon') || '.',
            '/today', 'miss-cleared:' || p_member || ':' || p_day || ':' || x, true)
     from unnest(v_people) x;
  return jsonb_build_object('cleared', v_cleared, 'kept_own', v_own);
end;
$function$;
