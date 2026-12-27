-- public.admin_member_ticks(p_space uuid, p_member uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222899000_end_pause.sql

CREATE OR REPLACE FUNCTION public.admin_member_ticks(p_space uuid, p_member uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date;
begin
  perform private.require_admin(p_space);
  if not exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_member) then
    raise exception 'not_a_member' using errcode = '22023';
  end if;
  v_today := private.member_date(p_space, p_member);
  return (select jsonb_build_object('today', count(*) filter (where d.day = v_today), 'yesterday', count(*) filter (where d.day = v_today - 1))
            from public.task_days d
           where d.space_id = p_space and d.owner_id = p_member and d.done and d.day between v_today - 1 and v_today);
end;
$function$;
