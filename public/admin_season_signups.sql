-- public.admin_season_signups(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222091000_admin_season_signups.sql
--   20270222800000_owner_only.sql

CREATE OR REPLACE FUNCTION public.admin_season_signups(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_admin(p_space);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', r.id, 'season', r.season, 'first_name', r.first_name, 'email', case when private.is_owner(p_space) then r.email end, 'whatsapp', case when private.is_owner(p_space) then r.whatsapp end, /* OWNER-ONLY */
             'focus', to_jsonb(r.focus), 'created_at', r.created_at,
             'invited_by', (select coalesce(nullif(btrim(p.first_name), ''), 'Member')
                              from public.friend_codes c join public.profiles p on p.id = c.user_id
                             where c.space_id = r.space_id and c.code = r.friend_code),
             -- One list, looked up per sign-up: no scan of the accounts for each row.
             'joined', r.email in (select lower(u.email) from public.memberships m join auth.users u on u.id = m.user_id
                                    where m.space_id = p_space and m.status = 'active' and u.email is not null))
           order by r.created_at desc, r.email)
      from public.website_registrations r where r.space_id = p_space), '[]'::jsonb);
end;
$function$;
