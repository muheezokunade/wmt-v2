-- M-PROFILES, step 1 of 2 (#27). profiles_select lets everyone who shares a Space read each other's whole profile:
-- Brother/Sister, time zone, prayer city and country, and whether they asked to delete their account. The screens
-- need far less from someone else, so the app asks here instead:
--   first name    anyone who shares a Space with them
--   gender        their buddy (Today's "Send her a voice note") and their Space's owner and admins
--   time zone     their Space's owner and admins (deadlines in the member's own time)
-- Step 2 closes profiles to its owner. It waits until the app that uses this function is live: the app before it
-- reads names from profiles, and would show none.
create function public.people(p_ids uuid[])
returns table (id uuid, first_name text, gender text, time_zone text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.first_name,
         case when a.is_self or a.is_admin or exists (
                select 1 from public.buddy_pairs b
                 where b.ended_on is null and private.is_member(b.space_id)
                   and ((b.member_a = me.id and b.member_b = p.id) or (b.member_b = me.id and b.member_a = p.id))
              ) then p.gender end,
         case when a.is_self or a.is_admin then p.time_zone end
    from (select private.current_user_id() as id) me
    join public.profiles p on p.id = any (p_ids)
    cross join lateral (
      select p.id = me.id as is_self,
             exists (select 1 from public.memberships m
                      where m.user_id = p.id and m.status = 'active'
                        and private.has_role(m.space_id, '{owner,admin}')) as is_admin
    ) a
   where a.is_self or private.shares_space(p.id)
$$;
revoke all on function public.people(uuid[]) from public, anon;
grant execute on function public.people(uuid[]) to authenticated;
