-- ADMIN-SIGNUPS (admin gap 3; Muheez's yes, #27 22 Dec): owners and admins see who signed up for a season on the Join
-- page (website_registrations, G-14), which nobody could read in the app. Read-only. "Joined" is by email: the address
-- they signed up with has an account that is active in this Space.
create function public.admin_season_signups(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin(p_space);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', r.id, 'season', r.season, 'first_name', r.first_name, 'email', r.email, 'whatsapp', r.whatsapp,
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
$$;
revoke all on function public.admin_season_signups(uuid) from public, anon;
grant execute on function public.admin_season_signups(uuid) to authenticated;
