-- ADHKAAR-PEOPLE (Muheez, 2 January 2027): while the adhkaar are open to WMT's owner alone, he can let people he names see them too, to
-- check them. Nobody is named here: that's a row each, added by script on his word. The list goes when everyone has the adhkaar.
-- The texts come with the app and aren't secret; this only says who is shown the tab. It holds while they're an active member.
-- Undo: scripts/oneoff/2027-01-adhkaar-people-undo.sql.
create table private.adhkaar_people (
  space_id uuid not null references public.spaces(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  given_at timestamptz not null default now(),
  primary key (space_id, user_id)
);
create index adhkaar_people_user on private.adhkaar_people (user_id);
alter table private.adhkaar_people enable row level security;
revoke all on private.adhkaar_people from public, anon, authenticated;

-- Whether the member asking is one of them. Nobody can ask about anyone else.
create function public.my_adhkaar(p_space uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.adhkaar_people a
                  join public.memberships m on m.space_id = a.space_id and m.user_id = a.user_id and m.status = 'active'
                 where a.space_id = p_space and a.user_id = private.current_user_id())
$$;
revoke all on function public.my_adhkaar(uuid) from public, anon;
grant execute on function public.my_adhkaar(uuid) to authenticated;
