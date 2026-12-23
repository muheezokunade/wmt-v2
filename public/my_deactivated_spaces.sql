-- public.my_deactivated_spaces()
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222166000_deactivate_member.sql

CREATE OR REPLACE FUNCTION public.my_deactivated_spaces()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name) order by m.created_at), '[]'::jsonb)
    from public.memberships m join public.spaces s on s.id = m.space_id
   where m.user_id = private.current_user_id() and m.status = 'deactivated'
$function$;
